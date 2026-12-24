package expo.modules.dockit

import android.graphics.Bitmap
import android.graphics.Color
import android.graphics.pdf.PdfRenderer
import android.os.ParcelFileDescriptor
import java.io.File
import kotlin.math.max
import kotlin.math.min
import kotlin.math.roundToInt

/** Reads PDFs with the engine built into Android. Keeps the last file open so scrolling stays quick. */
object PdfPages {
  private var key: String? = null
  private var renderer: PdfRenderer? = null

  @Synchronized
  private fun <T> use(file: File, block: (PdfRenderer) -> T): T {
    val wanted = "${file.path}:${file.length()}:${file.lastModified()}"
    val open = renderer
    if (open != null && key == wanted) return block(open)
    close()
    val fd = ParcelFileDescriptor.open(file, ParcelFileDescriptor.MODE_READ_ONLY)
    val fresh = try {
      PdfRenderer(fd)
    } catch (e: Exception) {
      fd.close()
      throw e
    }
    renderer = fresh
    key = wanted
    return block(fresh)
  }

  @Synchronized
  fun close() {
    try {
      renderer?.close()
    } catch (_: Exception) {
      // Already closed.
    }
    renderer = null
    key = null
  }

  /** Width and height of every page, in PDF points. */
  fun sizes(file: File): List<List<Int>> = use(file) { pdf ->
    (0 until pdf.pageCount).map { i ->
      val page = pdf.openPage(i)
      try {
        listOf(page.width, page.height)
      } finally {
        page.close()
      }
    }
  }

  fun render(file: File, index: Int, width: Int, target: File, quality: Int): IntArray = use(file) { pdf ->
    val page = pdf.openPage(index)
    try {
      // Cap the area so a poster-sized page can't exhaust memory.
      var scale = width.toFloat() / max(1, page.width)
      val area = page.width * scale * page.height * scale
      if (area > MAX_PIXELS) scale *= kotlin.math.sqrt(MAX_PIXELS / area)
      val w = max(1, (page.width * scale).roundToInt())
      val h = max(1, (page.height * scale).roundToInt())
      val bitmap = Bitmap.createBitmap(w, h, Bitmap.Config.ARGB_8888)
      bitmap.eraseColor(Color.WHITE)
      page.render(bitmap, null, null, PdfRenderer.Page.RENDER_MODE_FOR_DISPLAY)
      saveJpeg(bitmap, target, min(100, quality))
      bitmap.recycle()
      intArrayOf(w, h)
    } finally {
      page.close()
    }
  }

  private const val MAX_PIXELS = 16_000_000f
}
