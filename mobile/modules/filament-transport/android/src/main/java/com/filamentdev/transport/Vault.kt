package com.filamentdev.transport

import android.content.Context
import android.security.keystore.KeyGenParameterSpec
import android.security.keystore.KeyProperties
import android.util.AtomicFile
import java.io.File
import java.io.FileNotFoundException
import java.io.IOException
import java.security.GeneralSecurityException
import java.security.KeyStore
import java.security.ProviderException
import javax.crypto.Cipher
import javax.crypto.KeyGenerator
import javax.crypto.SecretKey
import javax.crypto.spec.GCMParameterSpec

private const val NAME = "filament.machines"
private const val IV = 12

/** The app's own folder, left out of the phone's backups: another phone could open none of it. */
internal class PrivateFile(context: Context) : Shelf {
  private val file = AtomicFile(File(context.noBackupFilesDir, "$NAME.json"))

  override fun read() = try {
    file.readFully()
  } catch (_: FileNotFoundException) {
    null
  }

  override fun write(bytes: ByteArray) {
    val out = file.startWrite()
    try {
      out.write(bytes)
      file.finishWrite(out)
    } catch (e: IOException) {
      file.failWrite(out)
      throw e
    }
  }
}

/**
 * A key the phone's hardware made and keeps. One the system dropped, or keeps and can use no more, is made anew as
 * something is sealed: what the old one sealed stays shut.
 */
internal class HardwareKey : Seal {
  private fun kept() = KeyStore.getInstance("AndroidKeyStore").apply { load(null) }.getKey(NAME, null) as SecretKey?

  private fun made(): SecretKey = KeyGenerator.getInstance(KeyProperties.KEY_ALGORITHM_AES, "AndroidKeyStore").run {
    init(
      KeyGenParameterSpec.Builder(NAME, KeyProperties.PURPOSE_ENCRYPT or KeyProperties.PURPOSE_DECRYPT)
        .setBlockModes(KeyProperties.BLOCK_MODE_GCM).setEncryptionPaddings(KeyProperties.ENCRYPTION_PADDING_NONE).setKeySize(256).build(),
    )
    generateKey()
  }

  private fun cipher() = Cipher.getInstance("AES/GCM/NoPadding")

  override fun close(words: ByteArray, about: ByteArray): ByteArray {
    fun by(key: SecretKey): ByteArray {
      val cipher = cipher().apply { init(Cipher.ENCRYPT_MODE, key) }
      cipher.updateAAD(about)
      return cipher.iv + cipher.doFinal(words)
    }
    return try { kept()?.let(::by) } catch (_: GeneralSecurityException) { null } catch (_: ProviderException) { null } ?: by(made())
  }

  override fun open(sealed: ByteArray, about: ByteArray): ByteArray {
    val cipher = cipher().apply { init(Cipher.DECRYPT_MODE, kept() ?: throw Fault("locked", "The key is gone"), GCMParameterSpec(128, sealed, 0, IV)) }
    cipher.updateAAD(about)
    return cipher.doFinal(sealed, IV, sealed.size - IV)
  }
}
