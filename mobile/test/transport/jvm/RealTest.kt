package com.filamentdev.transport

import org.json.JSONObject
import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
import org.junit.Rule
import org.junit.Test
import org.junit.rules.TemporaryFolder

/** The same connection with a Filament itself: its codes, its refusals, its socket. */
class RealTest {
  @get:Rule val folder = TemporaryFolder()

  @Test fun `a phone pairs with a Filament, asks it things, and hears that it is let in no more`() = Host("real.mjs").use { host ->
    val phone = Phone(folder.newFolder())
    fun code() = JSONObject("{\"v\":${host.tell("/code")}}").getString("v")
    val target = Target(host.origin, host.said.getString("print"))

    val wrong = phone.pair(target, "AAAA-AAAA")
    assertEquals(403, wrong.refused!!.status)
    assertTrue(JSONObject(wrong.refused.body).getString("error").isNotEmpty())

    val machine = phone.pair(target, code()).machine!!
    val about = JSONObject(phone.wait<Reply> { id, done -> phone.transport.look(id, target, done) }.body)
    assertEquals(listOf(about.getString("id").lowercase(), about.getString("name"), "full"), listOf(machine.id, machine.name, machine.scope))
    assertEquals("""["Test phone"]""", host.tell("/devices"))

    val me = JSONObject(phone.get(machine, "/api/remote/me").body)
    assertEquals("device" to machine.device, me.getString("who") to me.getJSONObject("device").getString("id"))
    // Where else it answers, by its own word.
    val lan = JSONObject(phone.get(machine, "/api/remote/lan?firewall=0").body)
    assertEquals(printOf(target.print!!), printOf(lan.getString("fingerprint")))
    assertEquals(listOf(host.origin), phone.transport.keep(machine.id, listOf(host.origin), lan.getString("fingerprint")).origins)
    assertEquals(200, phone.get(machine, "/api/state").status)
    assertEquals(404, phone.get(machine, "/api/nothing-there").status)

    phone.transport.connect("page", machine.id, host.origin, "/api/runs/socket")
    assertEquals(true, phone.next()["open"])
    phone.transport.send("page", """{"op":"here","key":"h"}""")
    assertEquals("""{"key":"h","here":true}""", phone.next()["text"])
    phone.transport.send("page", """{"op":"follow","key":"r","run":"none","since":0}""")
    assertEquals("""{"key":"r","missing":true}""", phone.next()["text"])

    val again = phone.pair(target, code()).machine!!
    val began = System.nanoTime()
    while (host.tell("/devices") != """["Test phone"]""" && System.nanoTime() - began < 5_000_000_000) Thread.sleep(20)
    assertEquals("""["Test phone"]""", host.tell("/devices"))
    // The socket was the first pairing's, which is over.
    assertTrue(phone.next()["end"] in listOf("cut", "closed"))

    host.tell("/revoke")
    val refused = phone.get(again, "/api/state")
    assertEquals(403 to "1", refused.status to refused.headers["x-filament-stranger"])
    phone.transport.connect("page", again.id, host.origin, "/api/runs/socket")
    assertEquals(mapOf("id" to "page", "end" to "refused", "status" to 403), phone.next())
    phone.transport.close()
  }
}
