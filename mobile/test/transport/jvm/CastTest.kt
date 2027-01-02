package com.filamentdev.transport

import okio.ByteString.Companion.toByteString
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test

class CastTest {
  /** A frame as a machine writes one. */
  private fun frame(seq: Int, key: Boolean? = null, of: String = "r-9"): String {
    val way = if (key == null) "\"way\":\"screencast\"" else "\"way\":\"video\",\"key\":$key,\"codec\":\"avc1.640033\""
    return "{\"key\":\"$of\",\"frame\":{\"tab\":\"t1\",\"seq\":$seq,\"data\":\"AQ==\",\"width\":1280,\"height\":800,$way}}"
  }

  @Test fun `a frame goes to what shows its cast and to nobody else`() {
    val casts = Casts()
    val drew = mutableListOf<Int>()
    assertFalse(casts.take("{\"key\":\"r-9\",\"cast\":{\"on\":true}}"))
    assertFalse("A run's own event", casts.take("{\"key\":\"r-1\",\"data\":{\"x\":\"y\",\"frame\":{\"tab\":\"t1\"}}}"))
    // A page at rest sends one: it waits for its view, and a video from the piece it can begin at.
    for (one in listOf(frame(1), frame(2))) assertTrue(casts.take(one))
    casts.show("r-9") { drew += it.seq }
    assertEquals(listOf(2), drew)
    assertTrue(casts.take(frame(3)))
    assertTrue(casts.take(frame(4, of = "r-10")))
    casts.leave("r-9")
    assertTrue(casts.take(frame(5)))
    casts.show("r-9") { drew += it.seq }
    assertEquals("What came once it was left is nobody's", listOf(2, 3), drew)
    val film = Casts()
    for (one in listOf(frame(1, key = false), frame(2, key = true), frame(3, key = false))) film.take(one)
    val pieces = mutableListOf<CastFrame>()
    film.show("r-9") { pieces += it }
    assertEquals(listOf("2 true true", "3 true false"), pieces.map { "${it.seq} ${it.film} ${it.key}" })
    assertEquals(listOf(1280.0, 800.0, 1.0), listOf(pieces[0].width, pieces[0].height, pieces[0].data.size.toDouble()))
  }

  @Test fun `a video says how it is made in the piece it begins with`() {
    fun bytes(vararg of: Int) = ByteArray(of.size) { of[it].toByte() }
    fun units(data: ByteArray) = Film.units(data).map { it.toByteString().hex() }
    assertEquals(listOf("0910", "6707", "6500000301"), units(bytes(0, 0, 0, 1, 9, 16, 0, 0, 1, 103, 7, 0, 0, 0, 1, 101, 0, 0, 3, 1)))
    assertEquals(emptyList<String>(), units(bytes()))
    val film = Film.of(bytes(0, 0, 0, 1, 103, 7, 0xff, 0, 0, 1, 104, 8, 0, 0, 1, 101, 9))!!
    assertEquals(listOf("000000016707ff", "000000016808"), listOf(film.sps, film.pps).map { it.toByteString().hex() })
    assertNull(Film.of(bytes(0, 0, 1, 65, 9)))
  }
}
