package expo.modules.dockit

import android.annotation.SuppressLint
import android.content.Context
import android.graphics.Bitmap
import android.graphics.Canvas
import android.graphics.Color
import android.graphics.Matrix
import android.graphics.Paint
import android.graphics.Path
import android.net.Uri
import android.os.SystemClock
import android.util.Size
import android.view.MotionEvent
import android.view.View
import android.widget.FrameLayout
import android.widget.LinearLayout
import androidx.annotation.OptIn
import androidx.camera.camera2.Camera2Config
import androidx.camera.core.Camera
import androidx.camera.core.CameraSelector
import androidx.camera.core.CameraXConfig
import androidx.camera.core.FocusMeteringAction
import androidx.camera.core.ImageAnalysis
import androidx.camera.core.ImageCapture
import androidx.camera.core.ImageCaptureException
import androidx.camera.core.ImageProxy
import androidx.camera.core.Preview
import androidx.camera.core.resolutionselector.AspectRatioStrategy
import androidx.camera.core.resolutionselector.ResolutionSelector
import androidx.camera.core.resolutionselector.ResolutionStrategy
import androidx.camera.lifecycle.ExperimentalCameraProviderConfiguration
import androidx.camera.lifecycle.ProcessCameraProvider
import androidx.camera.view.PreviewView
import androidx.core.content.ContextCompat
import androidx.lifecycle.LifecycleOwner
import expo.modules.kotlin.AppContext
import expo.modules.kotlin.viewevent.EventDispatcher
import expo.modules.kotlin.views.ExpoView
import java.io.File
import java.util.UUID
import java.util.concurrent.Executors
import java.util.concurrent.TimeUnit
import kotlin.math.abs
import kotlin.math.max
import kotlin.math.min

/**
 * The camera of the scan screen: live picture, an outline around the page, and a photo as
 * soon as the page is held still. Buttons and texts are drawn by app/camera.tsx.
 */
@SuppressLint("ViewConstructor")
class PageCameraView(context: Context, appContext: AppContext) : ExpoView(context, appContext) {
  /**
   * `hint` (see PageTracker.Hint), once `ready` with `torch`, and `missed` when an automatic
   * photo showed no page and was thrown away.
   */
  private val onState by EventDispatcher<Map<String, Any>>()
  private val onShutter by EventDispatcher<Map<String, Any>>()
  /** `uri`, and `quad` when a page was in view. */
  private val onPhoto by EventDispatcher<Map<String, Any>>()
  private val onProblem by EventDispatcher<Map<String, Any>>()

  var outputDir: File? = null
  @Volatile var auto = true
  var torch = false
    set(value) {
      field = value
      camera?.cameraControl?.enableTorch(value)
    }

  // CameraX adds the picture view later, which React Native would never lay out.
  override val shouldUseAndroidLayout = true

  private val picture = PreviewView(context).apply {
    implementationMode = PreviewView.ImplementationMode.COMPATIBLE
    scaleType = PreviewView.ScaleType.FIT_CENTER
  }
  private val outline = OutlineView(context)
  private val worker = Executors.newSingleThreadExecutor()
  private val tracker = PageTracker()

  private var provider: ProcessCameraProvider? = null
  private var preview: Preview? = null
  private var analysis: ImageAnalysis? = null
  private var capture: ImageCapture? = null
  private var camera: Camera? = null
  private var starting = false
  private var closed = false
  private var taking = false
  private var misses = 0
  private var hint: PageTracker.Hint? = null
  private var corners: FloatArray? = null
  private var lookedAt = 0L

  init {
    val stack = FrameLayout(context)
    val fill = { FrameLayout.LayoutParams(FrameLayout.LayoutParams.MATCH_PARENT, FrameLayout.LayoutParams.MATCH_PARENT) }
    stack.addView(picture, fill())
    stack.addView(outline, fill())
    addView(stack, LinearLayout.LayoutParams(LinearLayout.LayoutParams.MATCH_PARENT, LinearLayout.LayoutParams.MATCH_PARENT))
    focusOnTouch()
  }

  fun start() {
    if (starting || closed) return
    starting = true
    useBackCameraOnly()
    val owner = appContext.currentActivity as? LifecycleOwner ?: return fail("The app is not ready yet. Go back and try again.")
    val future = ProcessCameraProvider.getInstance(context)
    future.addListener({
      if (!closed) {
        try {
          bind(future.get(), owner)
        } catch (e: Exception) {
          fail("The camera could not be started. Another app may be using it.")
        }
      }
    }, ContextCompat.getMainExecutor(context))
  }

  fun stop() {
    if (closed) return
    closed = true
    analysis?.clearAnalyzer()
    listOfNotNull(preview, analysis, capture).forEach { provider?.unbind(it) }
    worker.shutdown()
  }

  private fun fail(message: String) = onProblem(mapOf("message" to message))

  private fun bind(cameras: ProcessCameraProvider, owner: LifecycleOwner) {
    // The same shape everywhere, so the outline fits the picture and the photo.
    fun shape() = ResolutionSelector.Builder().setAspectRatioStrategy(AspectRatioStrategy.RATIO_4_3_FALLBACK_AUTO_STRATEGY)
    val live = Preview.Builder().setResolutionSelector(shape().build()).build()
    live.surfaceProvider = picture.surfaceProvider
    val photo = ImageCapture.Builder()
      .setResolutionSelector(shape().setResolutionStrategy(ResolutionStrategy.HIGHEST_AVAILABLE_STRATEGY).build())
      .setCaptureMode(ImageCapture.CAPTURE_MODE_MAXIMIZE_QUALITY)
      .setJpegQuality(95)
      .build()
    val eyes = ImageAnalysis.Builder()
      .setResolutionSelector(
        shape().setResolutionStrategy(ResolutionStrategy(Size(640, 480), ResolutionStrategy.FALLBACK_RULE_CLOSEST_HIGHER_THEN_LOWER)).build(),
      )
      .setBackpressureStrategy(ImageAnalysis.STRATEGY_KEEP_ONLY_LATEST)
      .setOutputImageFormat(ImageAnalysis.OUTPUT_IMAGE_FORMAT_RGBA_8888)
      .build()
    eyes.setAnalyzer(worker) { image -> look(image) }

    val bound = cameras.bindToLifecycle(owner, CameraSelector.DEFAULT_BACK_CAMERA, live, photo, eyes)
    provider = cameras
    preview = live
    capture = photo
    analysis = eyes
    camera = bound
    val hasTorch = bound.cameraInfo.hasFlashUnit()
    if (torch && hasTorch) bound.cameraControl.enableTorch(true)
    onState(mapOf("ready" to true, "torch" to hasTorch))
  }

  /** Runs on the worker thread. Frames that arrive in the meantime are skipped. */
  private fun look(image: ImageProxy) {
    val now = SystemClock.elapsedRealtime()
    if (closed || now - lookedAt < 80) return image.close()
    lookedAt = now
    try {
      val frame = upright(image)
      val width = frame.width
      val height = frame.height
      val found = PageEdges.find(frame)?.let { list -> FloatArray(8) { list[it].toFloat() } }
      val pixels = IntArray(width * height)
      frame.getPixels(pixels, 0, width, 0, 0, width, height)
      frame.recycle()
      for (i in pixels.indices) {
        val p = pixels[i]
        pixels[i] = ((p shr 16 and 0xFF) * 77 + (p shr 8 and 0xFF) * 150 + (p and 0xFF) * 29) shr 8
      }
      val step = tracker.look(found, pixels, width, height, now)
      post { show(step, width.toFloat() / height) }
    } catch (_: Exception) {
      // One bad frame; the next one is already on its way.
    }
  }

  private fun upright(image: ImageProxy): Bitmap = image.use {
    val frame = it.toBitmap()
    val turn = it.imageInfo.rotationDegrees
    if (turn == 0) return@use frame
    val turned = Bitmap.createBitmap(frame, 0, 0, frame.width, frame.height, Matrix().apply { postRotate(turn.toFloat()) }, false)
    if (turned !== frame) frame.recycle()
    turned
  }

  private fun show(step: PageTracker.Step, ratio: Float) {
    if (closed) return
    corners = step.corners
    outline.show(step.corners, ratio, if (auto) step.steadiness else 0f)
    if (step.hint != hint) {
      hint = step.hint
      onState(mapOf("hint" to step.hint.name.lowercase()))
    }
    if (auto && !taking && step.steadiness >= 1f) takePhoto(automatic = true)
  }

  fun takePhoto(automatic: Boolean = false) {
    val capture = capture ?: return
    val dir = outputDir ?: return
    if (taking || closed) return
    taking = true
    worker.execute { tracker.photographed() }
    dir.mkdirs()
    val file = File(dir, "${UUID.randomUUID()}.jpg")
    val quad = corners?.map { it.toDouble() }
    onShutter(emptyMap())
    capture.takePicture(
      ImageCapture.OutputFileOptions.Builder(file).build(),
      ContextCompat.getMainExecutor(context),
      object : ImageCapture.OnImageSavedCallback {
        override fun onImageSaved(result: ImageCapture.OutputFileResults) {
          if (!automatic || closed) return deliver(file, quad)
          worker.execute {
            val found = try {
              PageEnhancer.findPage(file)
            } catch (_: Exception) {
              null
            }
            post { check(file, found, quad) }
          }
        }

        override fun onError(e: ImageCaptureException) {
          taking = false
          file.delete()
          fail("The photo could not be taken. Try again.")
        }
      },
    )
  }

  /**
   * Phones take a moment between the decision and the photo. If the page was pulled away in
   * that moment, the photo shows the table. After two in a row the photo is kept anyway: then
   * the page is simply hard to see.
   */
  private fun check(file: File, found: List<Double>?, seen: List<Double>?) {
    if (found == null && misses < 2) {
      misses++
      taking = false
      file.delete()
      if (closed) return
      worker.execute { tracker.forget() }
      onState(mapOf("missed" to true))
      return
    }
    misses = 0
    deliver(file, found ?: seen)
  }

  private fun deliver(file: File, quad: List<Double>?) {
    taking = false
    val photo = mutableMapOf<String, Any>("uri" to Uri.fromFile(file).toString())
    if (quad != null) photo["quad"] = quad
    onPhoto(photo)
  }

  @SuppressLint("ClickableViewAccessibility")
  private fun focusOnTouch() {
    picture.setOnTouchListener { _, event ->
      val control = camera?.cameraControl
      if (event.action == MotionEvent.ACTION_UP && control != null) {
        val point = picture.meteringPointFactory.createPoint(event.x, event.y)
        control.startFocusAndMetering(FocusMeteringAction.Builder(point).setAutoCancelDuration(4, TimeUnit.SECONDS).build())
        outline.focus(event.x, event.y)
      }
      true
    }
  }
}

private var configured = false

/** Skips the search for other cameras, so the picture appears sooner. */
@OptIn(ExperimentalCameraProviderConfiguration::class)
private fun useBackCameraOnly() {
  if (configured) return
  configured = true
  try {
    ProcessCameraProvider.configureInstance(
      CameraXConfig.Builder.fromConfig(Camera2Config.defaultConfig())
        .setAvailableCamerasLimiter(CameraSelector.DEFAULT_BACK_CAMERA)
        .build(),
    )
  } catch (_: IllegalStateException) {
    // Something else in the app started CameraX first. That works too.
  }
}

/** Draws the outline. Moves smoothly between the few positions a second that are measured. */
private class OutlineView(context: Context) : View(context) {
  private val unit = resources.displayMetrics.density
  private val sun = Color.rgb(255, 197, 49)
  private val line = Paint(Paint.ANTI_ALIAS_FLAG).apply {
    color = sun
    style = Paint.Style.STROKE
    strokeWidth = 3f * unit
    strokeJoin = Paint.Join.ROUND
  }
  private val area = Paint(Paint.ANTI_ALIAS_FLAG).apply { color = sun }
  private val dot = Paint(Paint.ANTI_ALIAS_FLAG).apply { color = sun }
  private val ring = Paint(Paint.ANTI_ALIAS_FLAG).apply {
    color = Color.WHITE
    style = Paint.Style.STROKE
    strokeWidth = 2f * unit
  }
  private val path = Path()

  private var goal: FloatArray? = null
  private val now = FloatArray(8)
  private var visible = 0f
  private var steady = 0f
  private var steadyGoal = 0f
  private var focusX = 0f
  private var focusY = 0f
  private var focusAt = 0L

  init {
    importantForAccessibility = IMPORTANT_FOR_ACCESSIBILITY_NO
  }

  fun show(corners: FloatArray?, ratio: Float, steadiness: Float) {
    steadyGoal = steadiness
    goal = corners?.let { c ->
      // The picture is fitted into the view, with empty space beside or above it.
      val w = min(width.toFloat(), height * ratio)
      val h = w / ratio
      FloatArray(8) { if (it % 2 == 0) (width - w) / 2 + c[it] * w else (height - h) / 2 + c[it] * h }
    }
    if (visible < 0.02f) goal?.copyInto(now)
    postInvalidateOnAnimation()
  }

  fun focus(x: Float, y: Float) {
    focusX = x
    focusY = y
    focusAt = SystemClock.uptimeMillis()
    postInvalidateOnAnimation()
  }

  override fun onDraw(canvas: Canvas) {
    val target = goal
    var moving = false
    if (target != null) {
      for (i in 0 until 8) {
        now[i] += (target[i] - now[i]) * 0.28f
        if (abs(target[i] - now[i]) > 0.5f) moving = true
      }
    }
    val shown = if (target != null) 1f else 0f
    visible += (shown - visible) * 0.2f
    steady += (steadyGoal - steady) * 0.2f
    if (abs(shown - visible) > 0.01f || abs(steadyGoal - steady) > 0.01f) moving = true

    if (visible > 0.02f) {
      path.rewind()
      path.moveTo(now[0], now[1])
      for (i in 1..3) path.lineTo(now[i * 2], now[i * 2 + 1])
      path.close()
      area.alpha = (visible * (36 + 84 * steady)).toInt()
      line.alpha = (visible * 255).toInt()
      dot.alpha = line.alpha
      canvas.drawPath(path, area)
      canvas.drawPath(path, line)
      for (i in 0..3) canvas.drawCircle(now[i * 2], now[i * 2 + 1], 5.5f * unit, dot)
    }

    val age = SystemClock.uptimeMillis() - focusAt
    if (focusAt > 0 && age < 700) {
      ring.alpha = (255 * min(1f, (700 - age) / 250f)).toInt()
      canvas.drawCircle(focusX, focusY, unit * (30 + 16 * max(0f, 1 - age / 180f)), ring)
      moving = true
    }
    if (moving) postInvalidateOnAnimation()
  }
}
