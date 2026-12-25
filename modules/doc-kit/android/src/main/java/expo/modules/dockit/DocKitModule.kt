package expo.modules.dockit

import android.app.Activity
import android.content.ComponentName
import android.content.ContentValues
import android.content.Context
import android.content.Intent
import android.net.Uri
import android.os.Build
import android.os.Environment
import android.provider.MediaStore
import android.provider.OpenableColumns
import android.webkit.MimeTypeMap
import com.google.mlkit.vision.common.InputImage
import com.google.mlkit.vision.documentscanner.GmsDocumentScannerOptions
import com.google.mlkit.vision.documentscanner.GmsDocumentScanning
import com.google.mlkit.vision.documentscanner.GmsDocumentScanningResult
import com.google.mlkit.vision.text.TextRecognition
import com.google.mlkit.vision.text.latin.TextRecognizerOptions
import expo.modules.kotlin.Promise
import expo.modules.kotlin.exception.CodedException
import expo.modules.kotlin.functions.Queues
import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition
import expo.modules.kotlin.records.Field
import expo.modules.kotlin.records.Record
import java.io.File
import java.util.UUID

class ScanOptions : Record {
  /** Folder (file://) the captured pages are copied into. */
  @Field val outputDir: String = ""
  @Field val pageLimit: Int = 0
}

class EnhanceOptions : Record {
  @Field val source: String = ""
  @Field val target: String = ""
  @Field val quad: List<Double>? = null
  @Field val rotation: Int = 0
  @Field val look: String = "original"
  @Field val brightness: Double = 0.0
  @Field val contrast: Double = 0.0
  @Field val maxEdge: Int = 3200
  @Field val quality: Int = 90
  @Field val ignoreOrientation: Boolean = false
}

class DocKitModule : Module() {
  private val recognizer by lazy { TextRecognition.getClient(TextRecognizerOptions.DEFAULT_OPTIONS) }
  private var pendingScan: Promise? = null
  private var pendingScanDir: File? = null

  private val context: Context
    get() = appContext.reactContext ?: throw CodedException("ERR_NO_CONTEXT", "The app is not ready yet.", null)

  private fun fileOf(uri: String): File =
    if (uri.startsWith("file://")) File(Uri.parse(uri).path!!) else File(uri)

  private fun uriOf(file: File): String = Uri.fromFile(file).toString()

  override fun definition() = ModuleDefinition {
    Name("DocKit")

    // --- Google's scanner -------------------------------------------------------------

    AsyncFunction("scan") { options: ScanOptions, promise: Promise ->
      val activity = appContext.currentActivity
      if (activity == null) {
        promise.reject(CodedException("ERR_NO_ACTIVITY", "Open the app before scanning.", null))
        return@AsyncFunction
      }
      if (pendingScan != null) {
        promise.reject(CodedException("ERR_SCAN_BUSY", "The scanner is already open.", null))
        return@AsyncFunction
      }
      val builder = GmsDocumentScannerOptions.Builder()
        .setScannerMode(GmsDocumentScannerOptions.SCANNER_MODE_FULL)
        .setResultFormats(GmsDocumentScannerOptions.RESULT_FORMAT_JPEG)
        .setGalleryImportAllowed(true)
      if (options.pageLimit > 0) builder.setPageLimit(options.pageLimit)

      pendingScan = promise
      pendingScanDir = fileOf(options.outputDir)
      GmsDocumentScanning.getClient(builder.build())
        .getStartScanIntent(activity)
        .addOnSuccessListener { sender ->
          try {
            activity.startIntentSenderForResult(sender, SCAN_REQUEST, null, 0, 0, 0)
          } catch (e: Exception) {
            finishScan { it.reject(CodedException("ERR_SCAN", "The scanner could not be opened.", e)) }
          }
        }
        .addOnFailureListener { e ->
          finishScan { it.reject(CodedException("ERR_SCAN_UNAVAILABLE", e.message ?: "The scanner is not available.", e)) }
        }
    }.runOnQueue(Queues.MAIN)

    OnActivityResult { _, payload ->
      if (payload.requestCode != SCAN_REQUEST) return@OnActivityResult
      val dir = pendingScanDir
      val data = payload.data
      if (payload.resultCode != Activity.RESULT_OK || dir == null) {
        finishScan { it.resolve(emptyList<String>()) }
        return@OnActivityResult
      }
      try {
        dir.mkdirs()
        val pages = GmsDocumentScanningResult.fromActivityResultIntent(data)?.pages.orEmpty()
        val copies = pages.map { page ->
          val target = File(dir, "${UUID.randomUUID()}.jpg")
          context.contentResolver.openInputStream(page.imageUri)!!.use { input ->
            target.outputStream().use { input.copyTo(it) }
          }
          uriOf(target)
        }
        finishScan { it.resolve(copies) }
      } catch (e: Exception) {
        finishScan { it.reject(CodedException("ERR_SCAN", "The scanned pages could not be saved.", e)) }
      }
    }

    // --- Our own camera ---------------------------------------------------------

    View(PageCameraView::class) {
      Events("onState", "onShutter", "onPhoto", "onProblem")
      Prop("outputDir") { view: PageCameraView, dir: String -> view.outputDir = fileOf(dir) }
      Prop("auto") { view: PageCameraView, on: Boolean -> view.auto = on }
      Prop("torch") { view: PageCameraView, on: Boolean -> view.torch = on }
      AsyncFunction("takePhoto") { view: PageCameraView -> view.takePhoto() }.runOnQueue(Queues.MAIN)
      OnViewDidUpdateProps { view: PageCameraView -> view.start() }
      OnViewDestroys { view: PageCameraView -> view.stop() }
    }

    // --- Page images ----------------------------------------------------------

    AsyncFunction("enhance") { options: EnhanceOptions ->
      val target = fileOf(options.target)
      val size = PageEnhancer.run(
        EnhanceRequest(
          source = fileOf(options.source),
          target = target,
          quad = options.quad?.takeIf { it.size == 8 }?.map { it.toFloat() }?.toFloatArray(),
          turns = ((options.rotation / 90) % 4 + 4) % 4,
          look = PageLook.entries.firstOrNull { it.name.equals(options.look, ignoreCase = true) } ?: PageLook.ORIGINAL,
          brightness = options.brightness.toFloat().coerceIn(-1f, 1f),
          contrast = options.contrast.toFloat().coerceIn(-1f, 1f),
          maxEdge = options.maxEdge.coerceIn(200, 5000),
          quality = options.quality.coerceIn(10, 100),
          useOrientationTag = !options.ignoreOrientation,
        )
      )
      mapOf("uri" to uriOf(target), "width" to size[0], "height" to size[1])
    }

    /** Corners of the page as x0,y0 .. x3,y3, or null when the photo shows no clear page. */
    AsyncFunction("findPage") { uri: String -> PageEnhancer.findPage(fileOf(uri)) }

    AsyncFunction("recognizeText") { uri: String, promise: Promise ->
      val image = try {
        InputImage.fromFilePath(context, Uri.fromFile(fileOf(uri)))
      } catch (e: Exception) {
        promise.reject(CodedException("ERR_IMAGE", "This page image could not be opened.", e))
        return@AsyncFunction
      }
      val w = image.width.toDouble().coerceAtLeast(1.0)
      val h = image.height.toDouble().coerceAtLeast(1.0)
      recognizer.process(image)
        .addOnSuccessListener { result ->
          val blocks = result.textBlocks.map { block ->
            mapOf(
              "text" to block.text,
              "lines" to block.lines.mapNotNull { line ->
                line.boundingBox?.let { box ->
                  mapOf(
                    "text" to line.text,
                    "x" to box.left / w,
                    "y" to box.top / h,
                    "w" to box.width() / w,
                    "h" to box.height() / h,
                  )
                }
              },
            )
          }
          promise.resolve(blocks)
        }
        .addOnFailureListener { e ->
          promise.reject(CodedException("ERR_OCR", e.message ?: "Text recognition failed.", e))
        }
    }

    // --- PDF ------------------------------------------------------------------

    AsyncFunction("pdfPageSizes") { uri: String ->
      try {
        PdfPages.sizes(fileOf(uri))
      } catch (e: SecurityException) {
        throw CodedException("ERR_PDF_PASSWORD", "This PDF is protected with a password.", e)
      } catch (e: Exception) {
        throw CodedException("ERR_PDF", "This file could not be read as a PDF.", e)
      }
    }

    AsyncFunction("renderPdfPage") { uri: String, index: Int, width: Int, target: String, quality: Int ->
      val out = fileOf(target)
      val size = PdfPages.render(fileOf(uri), index, width.coerceIn(60, 4000), out, quality)
      mapOf("uri" to uriOf(out), "width" to size[0], "height" to size[1])
    }

    // --- Files shared with other apps -------------------------------------------

    /** Copies a content:// or file:// document from another app into `targetDir`. */
    AsyncFunction("importUri") { uri: String, targetDir: String ->
      try {
        importUri(Uri.parse(uri), fileOf(targetDir))
      } catch (e: SecurityException) {
        throw CodedException("ERR_OPEN", "The other app did not give access to this file. Save it to the phone first, then open it here.", e)
      } catch (e: java.io.FileNotFoundException) {
        throw CodedException("ERR_OPEN", "This file no longer exists.", e)
      }
    }

    /**
     * Saves a file into the phone's Downloads (or Pictures for images), in a Paperloom
     * folder. Needs no permission on Android 10+. Returns false on older versions,
     * where the caller has to ask the user for a folder instead.
     */
    AsyncFunction("saveToDevice") { uri: String, name: String, mime: String ->
      if (Build.VERSION.SDK_INT < Build.VERSION_CODES.Q) return@AsyncFunction false
      val isImage = mime.startsWith("image/")
      val collection = if (isImage) MediaStore.Images.Media.getContentUri(MediaStore.VOLUME_EXTERNAL_PRIMARY)
        else MediaStore.Downloads.getContentUri(MediaStore.VOLUME_EXTERNAL_PRIMARY)
      val folder = if (isImage) Environment.DIRECTORY_PICTURES else Environment.DIRECTORY_DOWNLOADS
      val values = ContentValues().apply {
        put(MediaStore.MediaColumns.DISPLAY_NAME, name)
        put(MediaStore.MediaColumns.MIME_TYPE, mime)
        put(MediaStore.MediaColumns.RELATIVE_PATH, "$folder/Paperloom")
        put(MediaStore.MediaColumns.IS_PENDING, 1)
      }
      val resolver = context.contentResolver
      val target = resolver.insert(collection, values)
        ?: throw CodedException("ERR_SAVE", "The file could not be saved.", null)
      try {
        resolver.openOutputStream(target)!!.use { out -> fileOf(uri).inputStream().use { it.copyTo(out) } }
        resolver.update(target, ContentValues().apply { put(MediaStore.MediaColumns.IS_PENDING, 0) }, null, null)
      } catch (e: Exception) {
        resolver.delete(target, null, null)
        throw CodedException("ERR_SAVE", "The file could not be saved. Is the phone's storage full?", e)
      }
      true
    }

    /** Puts files into one zip. The keys are the names inside it. */
    AsyncFunction("pack") { files: Map<String, String>, target: String ->
      try {
        Archive.pack(files.mapValues { fileOf(it.value) }, fileOf(target))
      } catch (e: java.io.IOException) {
        throw CodedException("ERR_PACK", "The file could not be written. Is the phone's storage full?", e)
      }
    }

    AsyncFunction("unpack") { source: String, targetDir: String ->
      try {
        Archive.unpack(fileOf(source), fileOf(targetDir))
      } catch (e: java.util.zip.ZipException) {
        throw CodedException("ERR_UNPACK", "This backup is damaged and cannot be read.", e)
      } catch (e: java.io.IOException) {
        throw CodedException("ERR_UNPACK", "This backup could not be unpacked. It may be incomplete, or the phone's storage is full.", e)
      }
    }

    /** Writes a file into a document the user created with the system picker (older Android). */
    AsyncFunction("copyToContentUri") { uri: String, target: String ->
      context.contentResolver.openOutputStream(Uri.parse(target))!!.use { out ->
        fileOf(uri).inputStream().use { it.copyTo(out) }
      }
    }

    /** Hands a file to another installed app. `uri` must be a content:// uri from our file provider. */
    AsyncFunction("openInOtherApp") { uri: String, mime: String ->
      val activity = appContext.currentActivity
        ?: throw CodedException("ERR_NO_ACTIVITY", "The app is not in the foreground.", null)
      val view = Intent(Intent.ACTION_VIEW).apply {
        setDataAndType(Uri.parse(uri), mime)
        addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION)
      }
      val chooser = Intent.createChooser(view, null).apply {
        val self = ComponentName(activity.packageName, "${activity.packageName}.MainActivity")
        putExtra(Intent.EXTRA_EXCLUDE_COMPONENTS, arrayOf(self))
      }
      activity.startActivity(chooser)
    }.runOnQueue(Queues.MAIN)

    OnDestroy { PdfPages.close() }
  }

  private fun importUri(source: Uri, dir: File): Map<String, Any?> {
    val resolver = context.contentResolver
    var name: String? = null
    if (source.scheme == "content") {
      resolver.query(source, arrayOf(OpenableColumns.DISPLAY_NAME), null, null, null)?.use { cursor ->
        if (cursor.moveToFirst()) name = cursor.getString(0)
      }
    }
    val mime = resolver.getType(source)
    var fileName = (name ?: source.lastPathSegment?.substringAfterLast('/') ?: "document")
      .replace(Regex("[\\\\/:*?\"<>|\\p{Cntrl}]+"), "_").trimStart('.').ifBlank { "document" }
    if (!fileName.contains('.')) {
      MimeTypeMap.getSingleton().getExtensionFromMimeType(mime)?.let { fileName = "$fileName.$it" }
    }
    dir.mkdirs()
    val target = File(dir, fileName)
    val input = resolver.openInputStream(source)
      ?: throw CodedException("ERR_OPEN", "This file could not be opened.", null)
    input.use { stream -> target.outputStream().use { stream.copyTo(it) } }
    return mapOf("uri" to uriOf(target), "name" to fileName, "mime" to mime, "size" to target.length().toDouble())
  }

  private fun finishScan(block: (Promise) -> Unit) {
    val promise = pendingScan
    pendingScan = null
    pendingScanDir = null
    if (promise != null) block(promise)
  }

  private companion object {
    const val SCAN_REQUEST = 48213
  }
}
