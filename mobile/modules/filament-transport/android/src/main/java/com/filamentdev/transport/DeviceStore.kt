package com.filamentdev.transport

import android.content.Context
import android.security.keystore.KeyGenParameterSpec
import android.security.keystore.KeyProperties
import android.util.AtomicFile
import java.io.File
import java.io.FileNotFoundException
import java.security.KeyStore
import javax.crypto.Cipher
import javax.crypto.KeyGenerator
import javax.crypto.SecretKey
import javax.crypto.spec.GCMParameterSpec
import org.json.JSONArray

private const val ALIAS = "com.filamentdev.transport.devices"
private const val MAX_BYTES = 1024 * 1024

internal class DeviceStore(context: Context) {
  private val file = AtomicFile(File(context.noBackupFilesDir, ALIAS))

  private fun key(create: Boolean): SecretKey {
    val store = KeyStore.getInstance("AndroidKeyStore").apply { load(null) }
    (store.getKey(ALIAS, null) as? SecretKey)?.let { return it }
    ensure(create)
    val spec = KeyGenParameterSpec.Builder(ALIAS, KeyProperties.PURPOSE_ENCRYPT or KeyProperties.PURPOSE_DECRYPT)
      .setBlockModes(KeyProperties.BLOCK_MODE_GCM)
      .setEncryptionPaddings(KeyProperties.ENCRYPTION_PADDING_NONE)
      .setKeySize(256)
      .build()
    return KeyGenerator.getInstance("AES", "AndroidKeyStore").run {
      init(spec)
      generateKey()
    }
  }

  fun load(): List<Credential> = synchronized(lock) {
    val bytes = try {
      file.openRead().use {
        ensure(it.channel.size() in 28L..MAX_BYTES.toLong())
        it.readBytes()
      }
    } catch (_: FileNotFoundException) {
      return@synchronized emptyList()
    }
    val cipher = Cipher.getInstance("AES/GCM/NoPadding")
    cipher.init(Cipher.DECRYPT_MODE, key(false), GCMParameterSpec(128, bytes, 0, 12))
    val entries = JSONArray(cipher.doFinal(bytes, 12, bytes.size - 12).utf8())
    List(entries.length()) { Credential.restore(entries.getJSONObject(it)) }
  }

  fun update(change: (List<Credential>) -> List<Credential>) = synchronized(lock) {
    val entries = change(load())
    if (entries.isEmpty()) {
      file.delete()
      ensure(!file.baseFile.exists())
      return@synchronized
    }
    val data = JSONArray(entries.map { it.stored() }).toString().toByteArray()
    ensure(data.size <= MAX_BYTES - 28, "overflow")
    val cipher = Cipher.getInstance("AES/GCM/NoPadding")
    cipher.init(Cipher.ENCRYPT_MODE, key(true))
    ensure(cipher.iv.size == 12)
    val encrypted = cipher.doFinal(data)
    val output = file.startWrite()
    try {
      output.write(cipher.iv)
      output.write(encrypted)
      file.finishWrite(output)
    } catch (error: Exception) {
      file.failWrite(output)
      throw error
    }
  }

  private companion object {
    val lock = Any()
  }
}
