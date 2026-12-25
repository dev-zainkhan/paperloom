package expo.modules.dockit

import android.graphics.Bitmap
import kotlin.math.PI
import kotlin.math.abs
import kotlin.math.atan2
import kotlin.math.cos
import kotlin.math.hypot
import kotlin.math.max
import kotlin.math.min
import kotlin.math.roundToInt
import kotlin.math.sin

/**
 * Finds the four corners of a sheet of paper in a photo.
 *
 * Straight lines are collected with a Hough transform on relative contrast, so an edge in
 * deep shadow counts as much as one in full light. Of all four-sided shapes those lines
 * form, the best is large and has a clean edge along its whole rim.
 * Finally every side is settled on the exact edge.
 */
object PageEdges {
  private class P(val x: Float, val y: Float)
  private class Line(val angle: Int, val distance: Int)
  private class Shape(val area: Float, val corners: List<P>)

  private const val SIZE = 360
  private const val ANGLES = 180
  private val COS = FloatArray(ANGLES) { cos(it * PI / 180).toFloat() }
  private val SIN = FloatArray(ANGLES) { sin(it * PI / 180).toFloat() }

  /** x0,y0 .. x3,y3 from the top left clockwise, normalized 0..1, or null if there is no clear page. */
  fun find(photo: Bitmap): List<Double>? {
    val k = SIZE.toFloat() / max(photo.width, photo.height)
    var small = photo
    while (max(small.width, small.height) > SIZE * 2) {
      val next = Bitmap.createScaledBitmap(small, small.width / 2, small.height / 2, true)
      if (small !== photo) small.recycle()
      small = next
    }
    val scaled = Bitmap.createScaledBitmap(
      small, max(16, (photo.width * k).roundToInt()), max(16, (photo.height * k).roundToInt()), true,
    )
    if (small !== photo && small !== scaled) small.recycle()
    val w = scaled.width
    val h = scaled.height
    val px = IntArray(w * h)
    scaled.getPixels(px, 0, w, 0, 0, w, h)
    if (scaled !== photo) scaled.recycle()

    val gradient = Gradient(px, w, h)
    val corners = bestShape(gradient) ?: return null
    val exact = settle(gradient, corners)
    val cx = exact.map { it.x }.average().toFloat()
    val cy = exact.map { it.y }.average().toFloat()
    // A hair inside the edge, so no line of the table shows at the rim.
    return exact.flatMap {
      val x = it.x + (cx - it.x) * 0.006f
      val y = it.y + (cy - it.y) * 0.006f
      listOf((x / w).coerceIn(0f, 1f).toDouble(), (y / h).coerceIn(0f, 1f).toDouble())
    }
  }

  /** Relative contrast in x and y, from whichever colour channel shows it best. */
  private class Gradient(px: IntArray, val w: Int, val h: Int) {
    val x = FloatArray(w * h)
    val y = FloatArray(w * h)
    val size = FloatArray(w * h)

    init {
      for (shift in intArrayOf(16, 8, 0)) {
        val raw = FloatArray(w * h) { ((px[it] shr shift) and 0xFF).toFloat() }
        val g = blur(blur(raw, 1), 1)
        val local = blur(raw, 12)
        for (row in 1 until h - 1) for (col in 1 until w - 1) {
          val i = row * w + col
          val gx = (g[i + 1] - g[i - 1]) * 2 + (g[i - w + 1] - g[i - w - 1]) + (g[i + w + 1] - g[i + w - 1])
          val gy = (g[i + w] - g[i - w]) * 2 + (g[i + w + 1] - g[i - w + 1]) + (g[i + w - 1] - g[i - w - 1])
          val rx = gx / (local[i] + 12f)
          val ry = gy / (local[i] + 12f)
          val m = hypot(rx, ry)
          if (m > size[i]) {
            size[i] = m
            x[i] = rx
            y[i] = ry
          }
        }
      }
    }

    private fun blur(src: FloatArray, r: Int): FloatArray {
      val tmp = FloatArray(src.size)
      val out = FloatArray(src.size)
      val n = 2f * r + 1
      for (row in 0 until h) {
        var sum = 0f
        for (d in -r..r) sum += src[row * w + d.coerceIn(0, w - 1)]
        for (col in 0 until w) {
          tmp[row * w + col] = sum / n
          sum += src[row * w + min(w - 1, col + r + 1)] - src[row * w + max(0, col - r)]
        }
      }
      for (col in 0 until w) {
        var sum = 0f
        for (d in -r..r) sum += tmp[d.coerceIn(0, h - 1) * w + col]
        for (row in 0 until h) {
          out[row * w + col] = sum / n
          sum += tmp[min(h - 1, row + r + 1) * w + col] - tmp[max(0, row - r) * w + col]
        }
      }
      return out
    }

    /** Contrast at a point, measured across a line whose inward direction is (ix, iy). */
    fun across(px: Float, py: Float, ix: Float, iy: Float): Float {
      val col = px.roundToInt()
      val row = py.roundToInt()
      if (col !in 0 until w || row !in 0 until h) return 0f
      return x[row * w + col] * ix + y[row * w + col] * iy
    }
  }

  private fun bestShape(g: Gradient): List<P>? {
    val w = g.w
    val h = g.h
    val reach = hypot(w.toFloat(), h.toFloat()).toInt() + 2
    val width = 2 * reach + 1
    val votes = FloatArray(ANGLES * width)
    for (row in 0 until h) for (col in 0 until w) {
      val m = g.size[row * w + col]
      if (m <= 0.22f) continue
      val angle = atan2(g.y[row * w + col], g.x[row * w + col]) * 180f / PI.toFloat()
      for (d in -3..3) {
        val t = Math.floorMod((angle + d).roundToInt(), ANGLES)
        val r = (col * COS[t] + row * SIN[t]).roundToInt() + reach
        votes[t * width + r] += min(m, 1.2f) * (1f - abs(d) / 5f)
      }
    }
    val upright = strongest(votes, width, reach) { it < 38 || it > 142 }
    val level = strongest(votes, width, reach) { it in 53..127 }

    val shapes = ArrayList<Shape>()
    for (i in upright.indices) for (j in i + 1 until upright.size) {
      for (a in level.indices) for (b in a + 1 until level.size) {
        shapeOf(upright[i], upright[j], level[a], level[b], w, h)?.let(shapes::add)
      }
    }
    shapes.sortByDescending { it.area }

    var best: List<P>? = null
    var score = 0f
    for (shape in shapes) {
      if (1f + 0.6f * shape.area <= score) break // Nothing smaller can win any more.
      var total = 0f
      var weakest = 1f
      for (n in 0..3) {
        val side = rim(g, shape.corners[n], shape.corners[(n + 1) % 4])
        total += side
        weakest = min(weakest, side)
      }
      val support = total / 4f
      if (weakest < 0.36f || support < 0.55f + max(0f, 0.45f - shape.area) * 0.6f) continue
      // The weakest side counts extra: with a line of the table, half of two sides is missing.
      val value = 0.6f * support + 0.4f * weakest + 0.6f * shape.area
      if (value > score) {
        score = value
        best = shape.corners
      }
    }
    return best
  }

  private fun strongest(votes: FloatArray, width: Int, reach: Int, wanted: (Int) -> Boolean): List<Line> {
    val left = votes.copyOf()
    for (t in 0 until ANGLES) if (!wanted(t)) left.fill(0f, t * width, (t + 1) * width)
    val found = ArrayList<Line>()
    repeat(22) {
      var at = 0
      for (i in left.indices) if (left[i] > left[at]) at = i
      if (left[at] < 9f) return found
      val t = at / width
      val r = at % width
      found.add(Line(t, r - reach))
      // Clear the neighbourhood, so one thick edge doesn't fill the whole list.
      for (d in -7..7) {
        val turned = t + d
        val row = Math.floorMod(turned, ANGLES)
        val center = if (turned in 0 until ANGLES) r else 2 * reach - r
        left.fill(0f, row * width + max(0, center - 7), row * width + min(width, center + 8))
      }
    }
    return found
  }

  private fun cross(a: Line, b: Line): P? {
    val d = COS[a.angle] * SIN[b.angle] - SIN[a.angle] * COS[b.angle]
    if (abs(d) < 0.2f) return null
    return P(
      (a.distance * SIN[b.angle] - b.distance * SIN[a.angle]) / d,
      (b.distance * COS[a.angle] - a.distance * COS[b.angle]) / d,
    )
  }

  private fun shapeOf(v1: Line, v2: Line, h1: Line, h2: Line, w: Int, h: Int): Shape? {
    val points = listOf(cross(v1, h1) ?: return null, cross(v2, h1) ?: return null, cross(v2, h2) ?: return null, cross(v1, h2) ?: return null)
    if (points.any { it.x < -0.04f * w || it.x > 1.04f * w || it.y < -0.04f * h || it.y > 1.04f * h }) return null
    val byHeight = points.sortedBy { it.y }
    val top = byHeight.take(2).sortedBy { it.x }
    val bottom = byHeight.drop(2).sortedBy { it.x }
    val q = listOf(top[0], top[1], bottom[1], bottom[0])
    var twice = 0f
    for (n in 0..3) {
      val a = q[n]
      val b = q[(n + 1) % 4]
      twice += a.x * b.y - b.x * a.y
      if (hypot(b.x - a.x, b.y - a.y) < 0.22f * min(w, h)) return null
    }
    val area = abs(twice) / 2f / (w * h)
    return if (area < 0.24f) null else Shape(area, q)
  }

  /**
   * How much of a side is a real edge. Paper can be brighter than the desk on one side and
   * darker on another. It may also change once along a side, where a dark heading or a
   * coloured band begins; changing back and forth is print, not a rim.
   */
  private fun rim(g: Gradient, p: P, q: P): Float {
    val samples = 36
    val dx = q.x - p.x
    val dy = q.y - p.y
    val length = max(1f, hypot(dx, dy))
    val ix = -dy / length
    val iy = dx / length
    val kind = IntArray(samples) // 1: brighter inside, -1: brighter outside
    var seen = 0
    for (i in 0 until samples) {
      val f = (i + 0.5f) / samples
      val x = p.x + dx * f
      val y = p.y + dy * f
      if (x < 1 || x >= g.w - 2 || y < 1 || y >= g.h - 2) continue
      seen++
      var high = 0f
      var low = 0f
      for (o in -2..2) {
        val v = g.across(x + ix * o, y + iy * o, ix, iy)
        high = max(high, v)
        low = min(low, v)
      }
      // Print has both kinds of edge close together; the rim of a sheet has one.
      if (high > 0.14f && high > -low * 1.6f) kind[i] = 1
      else if (low < -0.14f && -low > high * 1.6f) kind[i] = -1
    }
    if (seen <= samples / 2) return 0f
    var best = 0f
    for (first in intArrayOf(1, -1)) {
      var hits = kind.count { it == -first }
      for (split in 0..samples) {
        if (split > 0) hits += if (kind[split - 1] == first) 1 else if (kind[split - 1] == -first) -1 else 0
        val changes = split in 1 until samples
        best = max(best, hits / samples.toFloat() - if (changes) 0.015f else 0f)
      }
    }
    return best
  }

  private fun settle(g: Gradient, corners: List<P>): List<P> {
    val sides = (0..3).map { n ->
      val p = corners[n]
      val q = corners[(n + 1) % 4]
      val dx = q.x - p.x
      val dy = q.y - p.y
      val length = hypot(dx, dy)
      val ix = -dy / length
      val iy = dx / length
      val hits = ArrayList<P>() // x: position along the side, y: distance of the real edge
      for (i in 0 until 48) {
        val f = (i + 0.5f) / 48
        var strongest = 0.12f
        var offset = Float.NaN
        for (o in -7..7) {
          val v = abs(g.across(p.x + dx * f + ix * o, p.y + dy * f + iy * o, ix, iy))
          if (v > strongest) {
            strongest = v
            offset = o.toFloat()
          }
        }
        if (!offset.isNaN()) hits.add(P(f, offset))
      }
      var base = 0f
      var slope = 0f
      for (limit in floatArrayOf(6f, 2.5f, 1.5f)) {
        val use = hits.filter { abs(it.y - base - slope * it.x) <= limit }
        if (use.size < 10) break
        val mx = use.map { it.x }.average().toFloat()
        val my = use.map { it.y }.average().toFloat()
        var spread = 0f
        var joint = 0f
        for (u in use) {
          spread += (u.x - mx) * (u.x - mx)
          joint += (u.x - mx) * (u.y - my)
        }
        slope = if (spread > 0f) joint / spread else 0f
        base = my - slope * mx
      }
      P(p.x + ix * base, p.y + iy * base) to P(q.x + ix * (base + slope), q.y + iy * (base + slope))
    }
    return (0..3).map { n ->
      val (a, b) = sides[(n + 3) % 4]
      val (c, d) = sides[n]
      val rx = b.x - a.x
      val ry = b.y - a.y
      val sx = d.x - c.x
      val sy = d.y - c.y
      val k = rx * sy - ry * sx
      if (abs(k) < 1e-3f) return corners
      val u = ((c.x - a.x) * sy - (c.y - a.y) * sx) / k
      P(a.x + rx * u, a.y + ry * u)
    }
  }
}
