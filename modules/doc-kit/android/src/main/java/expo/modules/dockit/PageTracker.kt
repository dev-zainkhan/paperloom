package expo.modules.dockit

import kotlin.math.abs
import kotlin.math.max
import kotlin.math.min
import kotlin.math.sqrt

/**
 * Watches the page from frame to frame: what to tell the person, and when the camera is
 * steady enough for a photo. No Android classes, so it can be tried out on any computer.
 */
class PageTracker {
  enum class Hint { SEARCH, DARK, HOLD, NEXT }

  /** `steadiness` runs from 0 to 1 while the camera is held still. At 1 it is time for the photo. */
  class Step(val hint: Hint, val corners: FloatArray?, val steadiness: Float)

  private var anchor: FloatArray? = null
  private var anchorAt = 0L
  private var steadyFrames = 0
  private var last: FloatArray? = null
  private var missed = 0
  private var missingSince = 0L

  /** Prints of the page in view, newest last. */
  private val recent = ArrayDeque<FloatArray>()
  /** Prints of the page that was photographed. Several, because no two frames are alike. */
  private val taken = ArrayDeque<FloatArray>()
  private var hasTaken = false
  private var wentAway = false
  private var strangeFrames = 0

  /**
   * `corners` are x0,y0 .. x3,y3 (0..1) or null when no page was found, `gray` is the
   * brightness of every pixel, `now` is in milliseconds.
   */
  fun look(corners: FloatArray?, gray: IntArray, width: Int, height: Int, now: Long): Step {
    if (corners == null) {
      if (missed++ == 0) missingSince = now
      // One blurred frame is no reason to drop the outline.
      if (missed < 3 && last != null) return Step(Hint.HOLD, last, 0f)
      last = null
      anchor = null
      recent.clear()
      strangeFrames = 0
      // A page that flickers in poor light is gone for a moment, a turned page for longer.
      if (now - missingSince >= AWAY_MS) wentAway = true
      return Step(if (brightness(gray) < 38f) Hint.DARK else if (hasTaken) Hint.NEXT else Hint.SEARCH, null, 0f)
    }
    missed = 0
    last = corners
    val from = anchor
    if (from == null || shift(from, corners) > 0.022f) {
      anchor = corners
      anchorAt = now
      steadyFrames = 0
    } else {
      steadyFrames++
    }
    val print = printOf(corners, gray, width, height)
    if (print != null) remember(recent, print)
    if (hasTaken && !isNewPage(print)) return Step(Hint.NEXT, corners, 0f)
    val time = (now - anchorAt) / STEADY_MS.toFloat()
    return Step(Hint.HOLD, corners, minOf(1f, time, steadyFrames / 4f))
  }

  /** Call when a photo is taken, so the same page is not photographed twice. */
  fun photographed() {
    taken.clear()
    taken.addAll(recent)
    hasTaken = true
    wentAway = false
    strangeFrames = 0
    anchor = null
  }

  /** Call when the photo turned out to show no page after all. */
  fun forget() {
    taken.clear()
    hasTaken = false
    anchor = null
  }

  /**
   * One frame can look different by chance; a new page looks different in every frame. An
   * empty sheet has no print, so there only leaving the picture counts.
   */
  private fun isNewPage(print: FloatArray?): Boolean {
    if (print == null || taken.isEmpty()) return wentAway
    // Pages of one document are set alike. Once the page has left, only a close match is the old one.
    if (taken.maxOf { likeness(it, print) } < if (wentAway) CLOSE_MATCH else SAME) {
      strangeFrames++
    } else {
      strangeFrames = 0
      remember(taken, print)
    }
    return strangeFrames >= 5
  }

  private fun remember(prints: ArrayDeque<FloatArray>, print: FloatArray) {
    prints.addLast(print)
    if (prints.size > 4) prints.removeFirst()
  }

  private fun shift(a: FloatArray, b: FloatArray): Float {
    var most = 0f
    for (i in a.indices) most = max(most, abs(a[i] - b[i]))
    return most
  }

  private fun brightness(gray: IntArray): Float {
    var sum = 0L
    var n = 0
    for (i in gray.indices step 7) {
      sum += gray[i]
      n++
    }
    return if (n == 0) 255f else sum / n.toFloat()
  }

  companion object {
    const val STEADY_MS = 800L
    const val COLUMNS = 36
    const val ROWS = 48
    const val AWAY_MS = 500L
    const val SAME = 0.5f
    const val CLOSE_MATCH = 0.75f
    private const val POINTS = 4
    private val SOFT = floatArrayOf(0.21f, 0.58f, 0.21f)

    /** A small picture of where the ink is on the page, independent of light and position. */
    fun printOf(c: FloatArray, gray: IntArray, width: Int, height: Int): FloatArray? {
      val cells = FloatArray(COLUMNS * ROWS)
      for (row in 0 until ROWS) for (col in 0 until COLUMNS) {
        var sum = 0f
        for (sy in 0 until POINTS) for (sx in 0 until POINTS) {
          // Stay off the rim, where the table shows when a corner is a little off.
          val u = 0.05f + 0.9f * (col + (sx + 0.5f) / POINTS) / COLUMNS
          val v = 0.05f + 0.9f * (row + (sy + 0.5f) / POINTS) / ROWS
          val x = (c[0] * (1 - u) + c[2] * u) * (1 - v) + (c[6] * (1 - u) + c[4] * u) * v
          val y = (c[1] * (1 - u) + c[3] * u) * (1 - v) + (c[7] * (1 - u) + c[5] * u) * v
          val px = (x * width).toInt().coerceIn(0, width - 1)
          val py = (y * height).toInt().coerceIn(0, height - 1)
          sum += gray[py * width + px]
        }
        cells[row * COLUMNS + col] = sum / (POINTS * POINTS)
      }
      // Lines of text are about as far apart as the cells; unsoftened, a hair's shift changes everything.
      val soft = soften(cells)
      // Compare each cell with its surroundings, so shadows don't count.
      val out = FloatArray(cells.size)
      var power = 0f
      for (row in 0 until ROWS) for (col in 0 until COLUMNS) {
        var sum = 0f
        var n = 0
        for (r in max(0, row - 3)..min(ROWS - 1, row + 3)) for (k in max(0, col - 3)..min(COLUMNS - 1, col + 3)) {
          sum += soft[r * COLUMNS + k]
          n++
        }
        val i = row * COLUMNS + col
        out[i] = soft[i] / max(1f, sum / n) - 1f
        power += out[i] * out[i]
      }
      // An empty sheet has nothing to recognise it by: 1 percent of contrast is only noise.
      if (sqrt(power / out.size) < 0.01f) return null
      return out
    }

    private fun soften(cells: FloatArray): FloatArray {
      val across = FloatArray(cells.size)
      val out = FloatArray(cells.size)
      for (row in 0 until ROWS) for (col in 0 until COLUMNS) {
        for (d in -1..1) across[row * COLUMNS + col] += SOFT[d + 1] * cells[row * COLUMNS + (col + d).coerceIn(0, COLUMNS - 1)]
      }
      for (row in 0 until ROWS) for (col in 0 until COLUMNS) {
        for (d in -1..1) out[row * COLUMNS + col] += SOFT[d + 1] * across[(row + d).coerceIn(0, ROWS - 1) * COLUMNS + col]
      }
      return out
    }

    /** 1 for the same picture, around 0 for unrelated ones. Forgives a shift of one cell. */
    fun likeness(a: FloatArray, b: FloatArray): Float {
      var best = -1f
      for (dy in -1..1) for (dx in -1..1) {
        var both = 0f
        var first = 0f
        var second = 0f
        for (row in max(0, dy) until ROWS + min(0, dy)) for (col in max(0, dx) until COLUMNS + min(0, dx)) {
          val x = a[row * COLUMNS + col]
          val y = b[(row - dy) * COLUMNS + col - dx]
          both += x * y
          first += x * x
          second += y * y
        }
        best = max(best, both / sqrt(max(1e-9f, first * second)))
      }
      return best
    }
  }
}
