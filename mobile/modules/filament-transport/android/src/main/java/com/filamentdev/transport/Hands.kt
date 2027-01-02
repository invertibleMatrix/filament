package com.filamentdev.transport

import android.app.Activity
import android.content.ClipData
import android.content.ContentValues
import android.content.Context
import android.content.Intent
import android.net.Uri
import android.os.Build
import android.os.Environment
import android.provider.MediaStore
import android.view.Window
import android.webkit.MimeTypeMap
import androidx.core.view.WindowCompat
import java.io.File
import java.io.IOException

/** What the app hands to the person, a file of its own in their Downloads and to another app, and how the phone's bar lies over it. */
internal object Hands {
  private fun typeOf(name: String) = MimeTypeMap.getSingleton().getMimeTypeFromExtension(name.substringAfterLast('.', "").lowercase()) ?: "application/octet-stream"

  /** A copy of it in the phone's Downloads, by its address there; null where an app needs the person's leave for that. */
  fun keep(context: Context, file: File): Uri? {
    if (Build.VERSION.SDK_INT < 29) return null
    val all = context.contentResolver
    val said = ContentValues().apply {
      put(MediaStore.Downloads.DISPLAY_NAME, file.name)
      put(MediaStore.Downloads.MIME_TYPE, typeOf(file.name))
      put(MediaStore.Downloads.RELATIVE_PATH, Environment.DIRECTORY_DOWNLOADS)
      put(MediaStore.Downloads.IS_PENDING, 1)
    }
    val to = all.insert(MediaStore.Downloads.EXTERNAL_CONTENT_URI, said) ?: throw Fault("full", "The phone took no file")
    try {
      (all.openOutputStream(to) ?: throw IOException("It opens none")).use { out -> file.inputStream().use { it.copyTo(out) } }
      all.update(to, ContentValues().apply { put(MediaStore.Downloads.IS_PENDING, 0) }, null, null)
    } catch (e: IOException) {
      all.delete(to, null, null)
      throw Fault("full", "The file could not be kept", e)
    }
    return to
  }

  /** The phone's own choice of who is given it. `content`: its address as another app may read it. */
  fun send(over: Activity, content: Uri, name: String) {
    val what = Intent(Intent.ACTION_SEND).setType(typeOf(name)).putExtra(Intent.EXTRA_STREAM, content).addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION)
    what.clipData = ClipData.newRawUri(name, content)
    over.startActivity(Intent.createChooser(what, name))
  }

  /** Nothing lies between the app and the phone's bar of buttons, which are light on a dark app. */
  fun bars(window: Window, dark: Boolean) {
    if (Build.VERSION.SDK_INT >= 29) window.isNavigationBarContrastEnforced = false
    WindowCompat.getInsetsController(window, window.decorView).isAppearanceLightNavigationBars = !dark
  }
}
