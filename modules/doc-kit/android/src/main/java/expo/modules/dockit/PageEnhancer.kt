package expo.modules.dockit

import android.graphics.Bitmap
import android.graphics.BitmapFactory
import android.graphics.Canvas
import android.graphics.Color
import android.graphics.Matrix
import android.graphics.Paint
import androidx.exifinterface.media.ExifInterface
import java.io.File
import java.io.FileOutputStream
import java.util.concurrent.Callable
import java.util.concurrent.Executors
import kotlin.math.abs
import kotlin.math.exp
import kotlin.math.hypot
import kotlin.math.ln
import kotlin.math.max
import kotlin.math.min
import kotlin.math.pow
import kotlin.math.roundToInt

enum class PageLook { ORIGINAL, CLEAN, VIVID, GRAY, BW }

class EnhanceRequest(
  val source: File,
  val target: File,
  /** Corners as x0,y0 .. x3,y3 (top-left, clockwise), normalized 0..1 on the upright source. */
  val quad: FloatArray?,
  /** Clockwise quarter turns, 0..3. */
  val turns: Int,
  val look: PageLook,
  /** Both -1..1, where 0 leaves the page alone. */
  val brightness: Float,
  val contrast: Float,
  val maxEdge: Int,
  val quality: Int,
  /** False for pictures from inside a PDF: PDF viewers ignore the camera's rotation tag. */
  val useOrientationTag: Boolean,
)

/** Writes the whole picture or nothing: `compress` reports a full disk only by returning false. */
internal fun saveJpeg(bitmap: Bitmap, target: File, quality: Int) {
  target.parentFile?.mkdirs()
  val complete = try {
    FileOutputStream(target).use { bitmap.compress(Bitmap.CompressFormat.JPEG, quality, it) }
  } catch (e: java.io.IOException) {
    false
  }
  if (!complete) {
    target.delete()
    throw java.io.IOException("The picture could not be saved. The phone's storage may be full.")
  }
}

/**
 * Turns a photo of a page into a clean page: perspective crop, rotation, then a
 * lighting correction that divides every pixel by an estimate of the light on the
 * paper there. Shadows and yellow light cancel out; ink and colours stay.
 */
object PageEnhancer {
  private val workers = Runtime.getRuntime().availableProcessors().coerceIn(2, 4)
  private val pool = Executors.newFixedThreadPool(workers)

  fun run(req: EnhanceRequest): IntArray {
    var page = decodeUpright(req.source, req.maxEdge, req.useOrientationTag)
    page = warp(page, req.quad, req.turns, req.maxEdge)
    if (req.look != PageLook.ORIGINAL || req.brightness != 0f || req.contrast != 0f) {
      applyLook(page, req)
    }
    saveJpeg(page, req.target, req.quality)
    val size = intArrayOf(page.width, page.height)
    page.recycle()
    return size
  }

  /** Corners of the page in a photo, or null when there is no clear page. */
  fun findPage(file: File): List<Double>? {
    val photo = decodeUpright(file, 720, true)
    return try {
      PageEdges.find(photo)
    } finally {
      photo.recycle()
    }
  }

  private fun decodeUpright(file: File, maxEdge: Int, useTag: Boolean): Bitmap {
    val bounds = BitmapFactory.Options().apply { inJustDecodeBounds = true }
    BitmapFactory.decodeFile(file.path, bounds)
    val longest = max(bounds.outWidth, bounds.outHeight)
    require(longest > 0) { "This image could not be read." }

    var sample = 1
    while (longest / (sample * 2) >= maxEdge) sample *= 2
    val opts = BitmapFactory.Options().apply {
      inSampleSize = sample
      inPreferredConfig = Bitmap.Config.ARGB_8888
      inMutable = true
    }
    val bitmap = BitmapFactory.decodeFile(file.path, opts)
      ?: throw IllegalArgumentException("This image could not be read.")

    if (!useTag) return bitmap

    val matrix = Matrix()
    when (ExifInterface(file.path).getAttributeInt(ExifInterface.TAG_ORIENTATION, ExifInterface.ORIENTATION_NORMAL)) {
      ExifInterface.ORIENTATION_ROTATE_90 -> matrix.postRotate(90f)
      ExifInterface.ORIENTATION_ROTATE_180 -> matrix.postRotate(180f)
      ExifInterface.ORIENTATION_ROTATE_270 -> matrix.postRotate(270f)
      ExifInterface.ORIENTATION_FLIP_HORIZONTAL -> matrix.postScale(-1f, 1f)
      ExifInterface.ORIENTATION_FLIP_VERTICAL -> matrix.postScale(1f, -1f)
      ExifInterface.ORIENTATION_TRANSPOSE -> { matrix.postRotate(90f); matrix.postScale(-1f, 1f) }
      ExifInterface.ORIENTATION_TRANSVERSE -> { matrix.postRotate(270f); matrix.postScale(-1f, 1f) }
      else -> return bitmap
    }
    val upright = Bitmap.createBitmap(bitmap, 0, 0, bitmap.width, bitmap.height, matrix, true)
    if (upright !== bitmap) bitmap.recycle()
    return upright
  }

  private fun warp(src: Bitmap, quad: FloatArray?, turns: Int, maxEdge: Int): Bitmap {
    val q = quad ?: floatArrayOf(0f, 0f, 1f, 0f, 1f, 1f, 0f, 1f)
    // Reordering the corners rotates the output: after one clockwise turn the old
    // bottom-left corner becomes the new top-left.
    val c = FloatArray(8)
    for (i in 0..3) {
      val from = ((i - turns) % 4 + 4) % 4
      c[i * 2] = q[from * 2] * src.width
      c[i * 2 + 1] = q[from * 2 + 1] * src.height
    }
    fun edge(a: Int, b: Int) = hypot(c[a * 2] - c[b * 2], c[a * 2 + 1] - c[b * 2 + 1])
    var w = max(edge(0, 1), edge(3, 2))
    var h = max(edge(0, 3), edge(1, 2))
    if (quad != null) {
      val ratio = trueRatio(c, src.width, src.height)
      if (ratio != null) if (w * ratio > h) h = w * ratio else w = h / ratio
    }
    val k = min(1f, maxEdge / max(w, h))
    w = max(16f, w * k)
    h = max(16f, h * k)

    val outW = w.roundToInt()
    val outH = h.roundToInt()
    if (quad == null && turns == 0 && outW == src.width && outH == src.height && src.isMutable && !src.hasAlpha()) return src

    val out = Bitmap.createBitmap(outW, outH, Bitmap.Config.ARGB_8888)
    val matrix = Matrix()
    matrix.setPolyToPoly(
      c, 0,
      floatArrayOf(0f, 0f, outW.toFloat(), 0f, outW.toFloat(), outH.toFloat(), 0f, outH.toFloat()), 0,
      4,
    )
    Canvas(out).apply {
      drawColor(Color.WHITE)
      drawBitmap(src, matrix, Paint(Paint.FILTER_BITMAP_FLAG or Paint.ANTI_ALIAS_FLAG))
    }
    src.recycle()
    return out
  }

  /**
   * Height divided by width of the real sheet. A page photographed at an angle looks shorter
   * than it is; knowing roughly how wide a phone camera sees is enough to undo that (Zhang and
   * He, "Whiteboard scanning"). Null when the result would be implausible.
   */
  private fun trueRatio(c: FloatArray, photoW: Int, photoH: Int): Float? {
    // Corners as rays from the camera. Phone main cameras are close to 26 mm equivalent.
    val focal = 0.75 * max(photoW, photoH)
    fun ray(i: Int) = doubleArrayOf((c[i * 2] - photoW / 2.0) / focal, (c[i * 2 + 1] - photoH / 2.0) / focal, 1.0)
    fun cross(a: DoubleArray, b: DoubleArray) =
      doubleArrayOf(a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0])
    fun dot(a: DoubleArray, b: DoubleArray) = a[0] * b[0] + a[1] * b[1] + a[2] * b[2]

    val topLeft = ray(0)
    val topRight = ray(1)
    val bottomRight = ray(2)
    val bottomLeft = ray(3)
    val k2 = dot(cross(topLeft, bottomRight), bottomLeft) / dot(cross(topRight, bottomRight), bottomLeft)
    val k3 = dot(cross(topLeft, bottomRight), topRight) / dot(cross(bottomLeft, bottomRight), topRight)
    val across = DoubleArray(3) { k2 * topRight[it] - topLeft[it] }
    val down = DoubleArray(3) { k3 * bottomLeft[it] - topLeft[it] }
    val ratio = kotlin.math.sqrt(dot(down, down) / dot(across, across)).toFloat()

    val seen = max(
      hypot(c[0] - c[6], c[1] - c[7]), hypot(c[2] - c[4], c[3] - c[5]),
    ) / max(hypot(c[0] - c[2], c[1] - c[3]), hypot(c[6] - c[4], c[7] - c[5]))
    return ratio.takeIf { it.isFinite() && it > seen * 0.7f && it < seen * 1.6f }
  }

  /** Colour of plain paper under the light at each point, one small plane per channel. */
  private class PaperMap(val w: Int, val h: Int, val planes: Array<FloatArray>, val fullLight: Float)

  /**
   * Estimates how the light falls on the paper.
   *
   * 1. Closing (max, then min) removes ink but leaves shadow edges where they are.
   * 2. Cells whose colour doesn't match the paper are pictures, not shadows: they are
   *    left out and bridged from the paper around them, so pictures keep their colours.
   * 3. Light can only fall off gradually. Soft shadows are followed exactly, while a
   *    sudden drop is treated as something printed.
   */
  private fun estimatePaper(page: Bitmap): PaperMap {
    // Halve repeatedly: averaging first keeps sensor noise out of the estimate.
    var small = page
    while (max(small.width, small.height) > 512) {
      val next = Bitmap.createScaledBitmap(small, max(8, small.width / 2), max(8, small.height / 2), true)
      if (small !== page) small.recycle()
      small = next
    }
    val w = small.width
    val h = small.height
    val n = w * h
    val px = IntArray(n)
    small.getPixels(px, 0, w, 0, 0, w, h)
    if (small !== page) small.recycle()

    val radius = max(3, max(w, h) / 55)
    val planes = Array(3) { c ->
      val shift = 16 - 8 * c
      val raw = FloatArray(n) { ((px[it] shr shift) and 0xFF) + 1f }
      minFilter(maxFilter(raw, w, h, radius), w, h, radius)
    }
    val (red, green, blue) = planes
    val light = FloatArray(n) { 0.299f * red[it] + 0.587f * green[it] + 0.114f * blue[it] }
    val threshold = light.copyOf().also { it.sort() }[(n * 0.8f).toInt().coerceAtMost(n - 1)]
    val bright = (0 until n).filter { light[it] >= threshold }
    fun typical(plane: FloatArray) = FloatArray(bright.size) { plane[bright[it]] }.also { it.sort() }[bright.size / 2]
    val paper = floatArrayOf(typical(red), typical(green), typical(blue))
    val warm = ln(paper[0] / paper[1])
    val cool = ln(paper[2] / paper[1])

    // 1 where the colour is that of the paper, whatever its brightness; 0 in pictures.
    var likeness = FloatArray(n) {
      val off = max(abs(ln(red[it] / green[it]) - warm), abs(ln(blue[it] / green[it]) - cool))
      ((0.42f - off) / 0.24f).coerceIn(0f, 1f)
    }
    // Ignore small paper-coloured spots inside pictures.
    val around = boxBlur(likeness, w, h, radius * 2)
    likeness = FloatArray(n) { if (around[it] > 0.55f) likeness[it] else 0f }

    val straight = FloatArray(n) { exp(-(0.003f + 0.032f * likeness[it])) }
    val slanted = FloatArray(n) { straight[it].pow(1.414f) }
    val out = Array(3) { c ->
      val e = FloatArray(n) { if (likeness[it] > 0.35f) planes[c][it] else 0f }
      repeat(2) { spreadLight(e, w, h, straight, slanted) }
      for (i in 0 until n) if (e[i] < 10f) e[i] = 10f
      boxBlur(e, w, h, max(1, radius / 2))
    }
    return PaperMap(w, h, out, 0.299f * paper[0] + 0.587f * paper[1] + 0.114f * paper[2])
  }

  /** Raises each cell to what its neighbours allow, there and back across the page. */
  private fun spreadLight(e: FloatArray, w: Int, h: Int, straight: FloatArray, slanted: FloatArray) {
    for (y in 0 until h) for (x in 0 until w) {
      val i = y * w + x
      var v = e[i]
      if (x > 0) v = max(v, e[i - 1] * straight[i])
      if (y > 0) {
        v = max(v, e[i - w] * straight[i])
        if (x > 0) v = max(v, e[i - w - 1] * slanted[i])
        if (x < w - 1) v = max(v, e[i - w + 1] * slanted[i])
      }
      e[i] = v
    }
    for (y in h - 1 downTo 0) for (x in w - 1 downTo 0) {
      val i = y * w + x
      var v = e[i]
      if (x < w - 1) v = max(v, e[i + 1] * straight[i])
      if (y < h - 1) {
        v = max(v, e[i + w] * straight[i])
        if (x < w - 1) v = max(v, e[i + w + 1] * slanted[i])
        if (x > 0) v = max(v, e[i + w - 1] * slanted[i])
      }
      e[i] = v
    }
  }

  private fun minFilter(src: FloatArray, w: Int, h: Int, r: Int): FloatArray {
    val flipped = maxFilter(FloatArray(src.size) { -src[it] }, w, h, r)
    for (i in flipped.indices) flipped[i] = -flipped[i]
    return flipped
  }

  private fun maxFilter(src: FloatArray, w: Int, h: Int, r: Int): FloatArray {
    val tmp = FloatArray(src.size)
    val out = FloatArray(src.size)
    for (y in 0 until h) for (x in 0 until w) {
      var m = Float.NEGATIVE_INFINITY
      for (i in max(0, x - r)..min(w - 1, x + r)) m = max(m, src[y * w + i])
      tmp[y * w + x] = m
    }
    for (y in 0 until h) for (x in 0 until w) {
      var m = Float.NEGATIVE_INFINITY
      for (i in max(0, y - r)..min(h - 1, y + r)) m = max(m, tmp[i * w + x])
      out[y * w + x] = m
    }
    return out
  }

  private fun boxBlur(src: FloatArray, w: Int, h: Int, r: Int): FloatArray {
    val tmp = FloatArray(src.size)
    val out = FloatArray(src.size)
    val n = (2 * r + 1).toFloat()
    for (y in 0 until h) {
      var sum = 0f
      for (i in -r..r) sum += src[y * w + i.coerceIn(0, w - 1)]
      for (x in 0 until w) {
        tmp[y * w + x] = sum / n
        sum += src[y * w + min(w - 1, x + r + 1)] - src[y * w + max(0, x - r)]
      }
    }
    for (x in 0 until w) {
      var sum = 0f
      for (i in -r..r) sum += tmp[i.coerceIn(0, h - 1) * w + x]
      for (y in 0 until h) {
        out[y * w + x] = sum / n
        sum += tmp[min(h - 1, y + r + 1) * w + x] - tmp[max(0, y - r) * w + x]
      }
    }
    return out
  }

  private class Tone(val black: Float, val white: Float, val gamma: Float, val saturation: Float, val sharpen: Float)

  private fun toneFor(look: PageLook) = when (look) {
    PageLook.ORIGINAL -> Tone(0f, 1f, 1f, 1f, 0f)
    PageLook.CLEAN -> Tone(0.06f, 0.90f, 1.15f, 1.15f, 0.5f)
    PageLook.VIVID -> Tone(0.12f, 0.86f, 1.3f, 1.6f, 0.7f)
    PageLook.GRAY -> Tone(0.08f, 0.90f, 1.2f, 0f, 0.6f)
    PageLook.BW -> Tone(0.60f, 0.77f, 1f, 0f, 0.9f)
  }

  /** 0..255 (after lighting correction) to the final 0..255. */
  private fun toneCurve(tone: Tone, brightness: Float, contrast: Float): IntArray {
    val gain = if (contrast >= 0) 1f + contrast * 1.2f else 1f + contrast * 0.6f
    return IntArray(256) { i ->
      var v = ((i / 255f - tone.black) / (tone.white - tone.black)).coerceIn(0f, 1f)
      v = v.pow(tone.gamma)
      v = (v - 0.5f) * gain + 0.5f + brightness * 0.35f
      (v.coerceIn(0f, 1f) * 255f).roundToInt()
    }
  }

  private fun applyLook(page: Bitmap, req: EnhanceRequest) {
    val w = page.width
    val h = page.height
    val tone = toneFor(req.look)
    val curve = toneCurve(tone, req.brightness, req.contrast)
    val paper = if (req.look == PageLook.ORIGINAL) null else estimatePaper(page)

    // Work through the page in bands so memory stays flat for any page size.
    val band = 256
    var above = IntArray(w)
    page.getPixels(above, 0, w, 0, 0, w, 1)
    var top = 0
    while (top < h) {
      val rows = min(band, h - top)
      val readRows = min(rows + 1, h - top)
      val src = IntArray(w * (rows + 2))
      System.arraycopy(above, 0, src, 0, w)
      page.getPixels(src, w, w, 0, top, w, readRows)
      if (readRows == rows) System.arraycopy(src, rows * w, src, (rows + 1) * w, w)
      above = src.copyOfRange(rows * w, (rows + 1) * w)

      val out = IntArray(w * rows)
      val share = (rows + workers - 1) / workers
      val jobs = (0 until workers).map { n ->
        Callable {
          val from = n * share
          val to = min(rows, from + share)
          for (row in from until to) shadeRow(src, out, row, top + row, w, h, tone, curve, paper)
        }
      }
      pool.invokeAll(jobs).forEach { it.get() }
      page.setPixels(out, 0, w, 0, top, w, rows)
      top += rows
    }
  }

  private fun shadeRow(
    src: IntArray, out: IntArray, row: Int, y: Int, w: Int, h: Int,
    tone: Tone, curve: IntArray, paper: PaperMap?,
  ) {
    val line = (row + 1) * w
    var my0 = 0
    var my1 = 0
    var fy = 0f
    if (paper != null) {
      val my = ((y + 0.5f) * paper.h / h - 0.5f).coerceIn(0f, (paper.h - 1).toFloat())
      my0 = my.toInt()
      my1 = min(paper.h - 1, my0 + 1)
      fy = my - my0
    }
    for (x in 0 until w) {
      val p = src[line + x]
      var r = ((p shr 16) and 0xFF).toFloat()
      var g = ((p shr 8) and 0xFF).toFloat()
      var b = (p and 0xFF).toFloat()

      if (paper != null) {
        val mx = ((x + 0.5f) * paper.w / w - 0.5f).coerceIn(0f, (paper.w - 1).toFloat())
        val mx0 = mx.toInt()
        val mx1 = min(paper.w - 1, mx0 + 1)
        val fx = mx - mx0
        val i00 = my0 * paper.w + mx0
        val i10 = my0 * paper.w + mx1
        val i01 = my1 * paper.w + mx0
        val i11 = my1 * paper.w + mx1
        val pr = mix(paper.planes[0], i00, i10, i01, i11, fx, fy)
        val pg = mix(paper.planes[1], i00, i10, i01, i11, fx, fy)
        val pb = mix(paper.planes[2], i00, i10, i01, i11, fx, fy)
        // 0 in full light, towards 1 in deep shadow, where noise would be amplified most.
        val dim = (1f - (0.299f * pr + 0.587f * pg + 0.114f * pb) / paper.fullLight).coerceIn(0f, 1f)

        val near = luma(src[line + max(0, x - 1)]) + luma(src[line + min(w - 1, x + 1)]) +
          luma(src[line - w + x]) + luma(src[line + w + x])
        val detail = (luma(p) - near / 4f) * tone.sharpen * (1f - dim)
        val gain = 255f * (1f + 0.14f * dim)
        r = (r + detail) * gain / pr
        g = (g + detail) * gain / pg
        b = (b + detail) * gain / pb
      }

      if (tone.saturation != 1f) {
        val l = 0.299f * r + 0.587f * g + 0.114f * b
        r = l + (r - l) * tone.saturation
        g = l + (g - l) * tone.saturation
        b = l + (b - l) * tone.saturation
      }

      out[row * w + x] = (0xFF shl 24) or
        (curve[r.toInt().coerceIn(0, 255)] shl 16) or
        (curve[g.toInt().coerceIn(0, 255)] shl 8) or
        curve[b.toInt().coerceIn(0, 255)]
    }
  }

  private fun luma(p: Int): Float =
    0.299f * ((p shr 16) and 0xFF) + 0.587f * ((p shr 8) and 0xFF) + 0.114f * (p and 0xFF)

  private fun mix(m: FloatArray, a: Int, b: Int, c: Int, d: Int, fx: Float, fy: Float): Float {
    val top = m[a] + (m[b] - m[a]) * fx
    val bottom = m[c] + (m[d] - m[c]) * fx
    return top + (bottom - top) * fy
  }
}
