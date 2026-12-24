package expo.modules.dockit

import java.io.File
import java.util.zip.Deflater
import java.util.zip.ZipEntry
import java.util.zip.ZipInputStream
import java.util.zip.ZipOutputStream

/** Backup files. Read and written as streams, so a big library doesn't have to fit in memory. */
object Archive {
  /** Same rule as src/lib/backupFormat.ts. Keeps a crafted file from writing anywhere else. */
  private val allowed = Regex("""(pages|files|covers)/[A-Za-z0-9][A-Za-z0-9_.-]*|paperloom-backup\.json""")

  /** `files` maps the name in the archive to the file on the phone. */
  fun pack(files: Map<String, File>, target: File) {
    try {
      ZipOutputStream(target.outputStream().buffered()).use { zip ->
        // Photos and PDFs are compressed already.
        zip.setLevel(Deflater.BEST_SPEED)
        for ((name, file) in files) {
          zip.putNextEntry(ZipEntry(name))
          file.inputStream().use { it.copyTo(zip) }
          zip.closeEntry()
        }
      }
    } catch (e: Exception) {
      target.delete()
      throw e
    }
  }

  fun unpack(source: File, dir: File) {
    ZipInputStream(source.inputStream().buffered()).use { zip ->
      while (true) {
        val entry = zip.nextEntry ?: break
        if (entry.isDirectory || !allowed.matches(entry.name)) continue
        val target = File(dir, entry.name)
        target.parentFile?.mkdirs()
        target.outputStream().use { zip.copyTo(it) }
      }
    }
  }
}
