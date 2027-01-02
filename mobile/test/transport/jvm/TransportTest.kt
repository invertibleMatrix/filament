package com.filamentdev.transport

import org.json.JSONObject
import org.junit.After
import org.junit.AfterClass
import org.junit.Assert.assertArrayEquals
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Before
import org.junit.BeforeClass
import org.junit.Rule
import org.junit.Test
import org.junit.rules.TemporaryFolder

class TransportTest {
  @get:Rule val folder = TemporaryFolder()
  private lateinit var phone: Phone
  private lateinit var machine: Machine
  private val target get() = Target(host.origin, JSONObject("{\"v\":${host.tell("/print")}}").getString("v"))

  @Before fun paired() {
    host.tell("/revoke")
    phone = Phone(folder.newFolder())
    machine = phone.pair(target).machine!!
    host.tell("/fresh")
  }

  @After fun closed() = phone.transport.close()

  // The seven faults of the first build.

  @Test fun `calls go over one kept connection`() {
    repeat(10) { assertEquals(200, phone.get(machine, "/api/echo").status) }
    assertEquals(1, host.count("connections"))
  }

  @Test fun `a machine is reached by its network addresses, its tailnet one and its tailnet name`() {
    val all = listOf(host.origin, "https://100.101.102.103:4141", "https://[fd7a:115c::1]:4141", "https://pc.tail1234.ts.net")
    assertEquals(all, phone.transport.keep(machine.id, all, null).origins)
    assertEquals("invalid", why { phone.transport.keep(machine.id, listOf("http://192.168.1.5:4141"), null) })
    assertEquals("invalid", why { phone.transport.keep(machine.id, listOf("https://me:pass@192.168.1.5"), null) })
    assertEquals("invalid", why { phone.transport.keep(machine.id, listOf("https://192.168.1.5/path"), null) })
    assertEquals("invalid", why { phone.transport.keep(machine.id, emptyList(), null) })
  }

  @Test fun `a machine is reached from anywhere at its home's door`() {
    for (wrong in listOf("line://81.2.69.1", "line://81.2.69.1:0", "line://81.2.69.1:70000", "line://81.2.69.1:443/path", "line:")) {
      assertEquals(wrong, "invalid", why { phone.transport.keep(machine.id, listOf(wrong), null) })
    }
    assertEquals(3, phone.transport.keep(machine.id, listOf(host.origin, host.line, "line://home.example:20350"), null).origins.size)
    fun far(path: String, body: String? = null, file: Boolean = false) = phone.ask(machine, Ask(host.line, if (body == null) "GET" else "POST", path, body = body, file = file))
    repeat(5) { assertEquals(200, far("/api/echo").status) }
    assertEquals("One connection, kept", 1, host.count("lines"))
    assertEquals(6_000_000, far("/api/large?bytes=12000000").body.length)
    assertEquals(70_000L, far("/api/picture", file = true).file!!.length())
    val long = "x".repeat(3_000_000)
    assertTrue(long in far("/api/echo", "\"$long\"").body)
    phone.transport.connect("far", machine.id, host.line, "/api/runs/socket")
    assertEquals(true, phone.next()["open"])
    phone.transport.send("far", "hello from away")
    assertEquals("hello from away", phone.next()["text"])
    // The phone slept: the ports here are others, and what was open goes on.
    phone.transport.refresh()
    assertEquals(200, far("/api/echo").status)
    phone.transport.send("far", "still there")
    assertEquals("still there", phone.next()["text"])
  }

  @Test fun `a home that knows the phone no more, or is not there, answers nothing`() {
    phone.transport.keep(machine.id, listOf(host.line, "line://127.0.0.1:9"), null)
    assertEquals("unreachable", why { phone.ask(machine, Ask("line://127.0.0.1:9", "GET", "/api/echo")) })
    host.tell("/revoke")
    assertEquals("unreachable", why { phone.ask(machine, Ask(host.line, "GET", "/api/echo")) })
    assertEquals(0, host.count("/api/echo"))
  }

  @Test fun `a page is shown at its own address, with a pass and no token`() {
    for (path in listOf("/launch-week/", "/launch-week/_filament/v/2/")) {
      val (url, status) = phone.page(machine, host.pages + path)
      assertEquals(302, status)
      assertEquals(host.pages + path.replace("/launch-week", "/launch-week/~cGFzcw.c2lnbmVk"), url.toString())
    }
    val port = java.net.URI(host.pages).port
    assertEquals("The web view holds it to the machine's pin", phone.transport.machines()[0].first.pin, Pages.pin("127.0.0.1", port))
    assertNull(Pages.pin("127.0.0.1", port + 1))
    val asked = host.count("pages")
    for (wrong in listOf("https://localhost:$port/launch-week/", "https://elsewhere.example/launch-week/", "http://127.0.0.1:$port/launch-week/", "https://me:pass@127.0.0.1:$port/x/", "line://127.0.0.1:$port/x/", "")) {
      assertEquals(wrong, "invalid", why { phone.page(machine, wrong) })
    }
    assertEquals("The token went nowhere else", asked, host.count("pages"))
  }

  @Test fun `a page is shown from anywhere at a port of its own`() {
    phone.transport.keep(machine.id, listOf(host.line), null)
    val first = phone.page(machine, "https://127.0.0.1:1/launch-week/", host.line).url!!
    assertEquals("https://127.0.0.1:${first.port}/launch-week/~cGFzcw.c2lnbmVk/", first.toString())
    assertEquals(phone.transport.machines()[0].first.pin, Pages.pin("127.0.0.1", first.port))
    // Asked for again after the phone slept, it is still shown there: what it shows goes on asking at that port.
    phone.transport.refresh()
    assertEquals(first.port, phone.page(machine, "https://127.0.0.1:1/other/", host.line).url!!.port)
    assertEquals(200, phone.ask(machine, Ask(host.line, "GET", "/api/echo")).status)
  }

  @Test fun `a machine that is another, or knows the phone no more, shows no page`() {
    phone.page(machine, host.pages + "/launch-week/")
    host.tell("/revoke")
    assertEquals(Shown(null, 403), phone.page(machine, host.pages + "/launch-week/"))
    val asked = host.count("pages")
    host.tell("/new-key")
    phone.transport.refresh()
    assertEquals("trust", why { phone.page(machine, host.pages + "/launch-week/") })
    assertEquals(asked, host.count("pages"))
  }

  @Test fun `no answer takes a pairing away`() {
    for (path in listOf("/api/say?status=200&body=garbage", "/api/say?status=200&body=%FF%FE", "/api/say?status=401", "/api/say?status=403", "/api/say?status=500")) phone.get(machine, path)
    assertEquals("cut", why { phone.get(machine, "/api/half") })
    host.tell("/revoke")
    val refused = phone.get(machine, "/api/echo")
    assertEquals(403 to "1", refused.status to refused.headers["x-filament-stranger"])
    assertEquals(listOf(machine.id to true), phone.transport.machines().map { it.first.id to it.second })
  }

  @Test fun `a phone that lost its key names its machines and pairs again`() {
    phone.loseKey()
    assertEquals(listOf("Sample host" to false), phone.transport.machines().map { it.first.name to it.second })
    assertEquals("locked", why { phone.get(machine, "/api/echo") })
    machine = phone.pair(target).machine!!
    assertEquals(200, phone.get(machine, "/api/echo").status)
    assertEquals(listOf(true), phone.transport.machines().map { it.second })
  }

  @Test fun `a picture comes as its bytes and a long answer whole`() {
    val picture = phone.get(machine, "/api/picture", file = true)
    assertEquals("image/png", picture.headers["content-type"])
    assertArrayEquals(ByteArray(70_000) { (it % 256).toByte() }, picture.file!!.readBytes())
    assertEquals(picture.file, phone.get(machine, "/api/picture", file = true).file)
    assertEquals(1, picture.file.parentFile!!.list()!!.size)
    assertEquals(6_000_000, phone.get(machine, "/api/large?bytes=12000000").body.length)
    assertEquals("large", why { phone.get(machine, "/api/large?bytes=40000000") })
    assertEquals("late", why { phone.ask(machine, Ask(host.origin, "GET", "/api/slow?ms=3000", limit = 300)) })
  }

  @Test fun `a socket carries words both ways, large ones too, and says how it ended`() {
    fun open(id: String) {
      phone.transport.connect(id, machine.id, host.origin, "/api/runs/socket")
      assertEquals(mapOf("id" to id, "open" to true), phone.next())
    }
    open("one")
    for (n in 1..200) phone.transport.send("one", "word $n é")
    for (n in 1..200) assertEquals("word $n é", phone.next()["text"])
    phone.transport.send("one", "large 6000000")
    assertEquals(3_000_000, (phone.next()["text"] as String).length)
    phone.transport.send("one", "close")
    assertEquals("closed", phone.next()["end"])
    open("two")
    phone.transport.send("two", "drop")
    assertEquals("cut", phone.next()["end"])
    open("three")
    phone.transport.cancel("three")
    assertEquals("cancelled", phone.next()["end"])
    assertEquals("unreachable", why { phone.transport.send("three", "to nobody") })
    host.tell("/revoke")
    phone.transport.connect("four", machine.id, host.origin, "/api/runs/socket")
    assertEquals(mapOf("id" to "four", "end" to "refused", "status" to 403), phone.next())
    phone.transport.connect("five", "nobody", host.origin, "/api/runs/socket")
    assertEquals("unknown", phone.next()["end"])
    assertTrue(phone.heard.isEmpty())
  }

  @Test fun `any path, method and header is the app's to name`() {
    val body = """{"words":"café"}"""
    val said = JSONObject(phone.ask(machine, Ask(host.origin, "PATCH", "/api/echo?made=tomorrow", mapOf("x-filament-tab" to "phone"), body)).body)
    assertEquals(listOf("PATCH", body), listOf(said.getString("method"), said.getString("body")))
    val headers = said.getJSONObject("headers")
    assertEquals(listOf("phone", "application/json"), listOf(headers.getString("x-filament-tab"), headers.getString("content-type")))
    assertEquals("0", JSONObject(phone.ask(machine, Ask(host.origin, "DELETE", "/api/echo")).body).getJSONObject("headers").getString("content-length"))
  }

  @Test fun `files go in the body where their names stand`() {
    // One that ends within three bytes, over the edge of a piece, and one of none.
    val bytes = ByteArray(3 * 64 * 1024 + 70_001) { (it * 31).toByte() }
    val large = java.io.File.createTempFile("large", null).apply { writeBytes(bytes) }
    val empty = java.io.File.createTempFile("empty", null)
    val said = JSONObject(phone.ask(machine, Ask(host.origin, "POST", "/api/echo", body = """["é","<two>","<one>","end"]""", carries = mapOf("<one>" to large, "<two>" to empty))).body)
    assertEquals("""["é","","${java.util.Base64.getEncoder().encodeToString(bytes)}","end"]""", said.getString("body"))
    assertEquals("application/json", said.getJSONObject("headers").getString("content-type"))
    large.delete()
    assertEquals("invalid", why { phone.ask(machine, Ask(host.origin, "POST", "/api/echo", body = "<one>", carries = mapOf("<one>" to large))) })
  }

  @Test fun `an answer is over with its head where that is asked for`() {
    val begun = phone.ask(machine, Ask(host.origin, "POST", "/api/begins", body = "{}", limit = 5000, head = true))
    assertEquals("7" to "", begun.headers["x-filament-turn"] to begun.body)
    // A refusal says why all the same.
    assertEquals("no", phone.ask(machine, Ask(host.origin, "GET", "/api/say?status=409&body=no", head = true)).body)
  }

  // Who it speaks with.

  @Test fun `the token goes nowhere but to the machine`() {
    for (path in listOf("//192.0.2.7/api/echo", "/\\192.0.2.7/api/echo", "https://192.0.2.7/", "api/echo", "")) assertEquals(path, "invalid", why { phone.get(machine, path) })
    assertEquals("invalid", why { phone.ask(machine, Ask("https://192.0.2.7:4141", "GET", "/api/echo")) })
    assertEquals(307, phone.get(machine, "/api/redirect").status)
    assertEquals(0, host.count("/api/trap"))
  }

  @Test fun `the token never reaches the app`() {
    val token = String(phone.kept!!).also { assertFalse("fdt_" in it) }
    assertEquals(emptyList<String>(), phone.get(machine, "/api/say?status=200").headers.keys.filter { "cookie" in it })
    val mine = phone.post(machine, "/api/echo", headers = mapOf("Authorization" to "Bearer other"))
    assertEquals(200, mine.status)
    assertTrue(token.isNotEmpty())
  }

  @Test fun `words that look like a token are only words`() {
    val words = "fdt_" + "a".repeat(43)
    assertEquals(words, phone.get(machine, "/api/say?status=200&body=$words").body)
  }

  @Test fun `a renewed certificate is the same machine, after a restart too`() {
    host.tell("/renew")
    assertEquals(200, phone.get(machine, "/api/echo").status)
    phone.restart()
    host.tell("/renew")
    assertEquals(200, phone.get(machine, "/api/echo").status)
  }

  @Test fun `another machine at the address hears nothing, whatever connection was open`() {
    assertEquals(200, phone.get(machine, "/api/echo").status)
    host.tell("/new-key")
    host.tell("/fresh")
    assertEquals("trust", why { phone.get(machine, "/api/echo") })
    assertEquals("trust", why { phone.post(machine, "/api/echo", "{}") })
    phone.transport.connect("one", machine.id, host.origin, "/api/runs/socket")
    assertEquals("trust", phone.next()["end"])
    assertEquals(0, host.count("/api/echo"))
    // The machine says its new certificate over another way of its own.
    phone.transport.keep(machine.id, listOf(host.origin), target.print)
    assertEquals(200, phone.get(machine, "/api/echo").status)
  }

  @Test fun `a connection open for one certificate serves no other`() {
    assertEquals(200, phone.get(machine, "/api/echo").status)
    assertEquals("trust", why { phone.wait<Reply> { id, done -> phone.transport.look(id, Target(host.origin, "00".repeat(32)), done) } })
    assertEquals("invalid", why { phone.pair(Target(host.origin, null)) })
    assertEquals("invalid", why { phone.pair(Target(host.origin, "00")) })
  }

  // What may have been heard.

  @Test fun `what may have been heard is sent once`() {
    assertEquals("cut", why { phone.post(machine, "/api/hang-up", "{}") })
    assertEquals("cut", why { phone.ask(machine, Ask(host.origin, "DELETE", "/api/hang-up")) })
    assertEquals(2, host.count("/api/hang-up"))
  }

  @Test fun `a connection the machine closed is made anew`() {
    assertEquals(200, phone.get(machine, "/api/echo").status)
    host.tell("/cut")
    assertEquals(200, phone.post(machine, "/api/echo", "{}").status)
  }

  @Test fun `a phone that changed network takes new connections`() {
    phone.get(machine, "/api/echo")
    phone.transport.refresh()
    phone.get(machine, "/api/echo")
    assertEquals(2, host.count("connections"))
  }

  @Test fun `a machine that ends each connection as it is made is given up`() {
    host.tell("/ends")
    val began = System.nanoTime()
    assertEquals("unreachable", why { phone.ask(machine, Ask(host.origin, "POST", "/api/echo", body = "{}", limit = 0)) })
    host.tell("/stays")
    assertTrue(System.nanoTime() - began < 5_000_000_000)
    assertEquals(200, phone.post(machine, "/api/echo", "{}").status)
  }

  @Test fun `a message larger than a socket takes was not said`() {
    phone.transport.connect("one", machine.id, host.origin, "/api/runs/socket")
    phone.next()
    assertEquals("unreachable", why { phone.transport.send("one", "a".repeat(17_000_000)) })
    assertTrue("end" in phone.next())
  }

  @Test fun `a machine that is off is told from one that went quiet`() {
    host.tell("/down")
    assertEquals("unreachable", why { phone.post(machine, "/api/echo", "{}") })
    phone.transport.connect("one", machine.id, host.origin, "/api/runs/socket")
    assertEquals("unreachable", phone.next()["end"])
    host.tell("/up")
    assertEquals(200, phone.get(machine, "/api/echo").status)
  }

  @Test fun `a call that is stopped ends at once, and its id serves again`() {
    fun ask(id: String, done: (Result<Reply>) -> Unit, ms: Int) = phone.transport.request(id, machine.id, Ask(host.origin, "GET", "/api/slow?ms=$ms"), done)
    val began = System.nanoTime()
    assertEquals("cancelled", why { phone.wait<Reply> { id, done -> ask(id, done, 9000); phone.transport.cancel(id) } })
    assertEquals("invalid", why { phone.wait<Reply> { id, done -> ask(id, {}, 9000); ask(id, done, 1); phone.transport.cancel(id) } })
    assertTrue(System.nanoTime() - began < 5_000_000_000)
    assertEquals("late", phone.wait<Reply> { _, done -> ask("again", done, 1) }.body)
    assertEquals("late", phone.wait<Reply> { _, done -> ask("again", done, 1) }.body)
  }

  // Pairing.

  @Test fun `a machine says who it is before it is paired with, and refuses in its own words`() {
    val new = Phone(folder.newFolder())
    assertEquals("Sample host", JSONObject(new.wait<Reply> { id, done -> new.transport.look(id, target, done) }.body).getString("name"))
    val refused = new.pair(target, "WRONGONE")
    assertNull(refused.machine)
    assertEquals(403 to "that code is not one", refused.refused!!.status to JSONObject(refused.refused.body).getString("error"))
    assertEquals(0, new.transport.machines().size)
  }

  @Test fun `the certificate at a typed address is read, and nothing is asked there`() {
    val new = Phone(folder.newFolder())
    fun read(at: String) = new.wait<String> { id, done -> new.transport.certificate(id, at, done) }
    assertEquals(printOf(target.print!!), read(host.origin))
    assertEquals("{}", host.tell("/counts"))
    host.tell("/new-key")
    assertEquals(printOf(target.print!!), read(host.origin))
    assertEquals("invalid", why { read("http://127.0.0.1:1") })
    host.tell("/down")
    assertEquals("unreachable", why { read(host.origin) })
    host.tell("/up")
  }

  @Test fun `pairing again takes the first pairing's place, there too`() {
    // The first is signed out by the way the second came: one it was known by before may lead nowhere now.
    phone.transport.keep(machine.id, listOf("https://127.0.0.1:1", host.origin), null)
    val again = phone.pair(target).machine!!
    assertEquals(machine.id, again.id)
    assertEquals(1, phone.transport.machines().size)
    assertEquals(200, phone.get(again, "/api/echo").status)
    val began = System.nanoTime()
    while (host.tell("/tokens") != "1" && System.nanoTime() - began < 5_000_000_000) Thread.sleep(20)
    assertEquals("1", host.tell("/tokens"))
  }

  @Test fun `a machine with another's id takes no machine's place`() {
    Host("host.mjs").use { other ->
      val refused = why { phone.pair(Target(other.origin, other.said.getString("print"))) }
      assertEquals("taken", refused)
      assertEquals(200, phone.get(machine, "/api/echo").status)
      val began = System.nanoTime()
      while (other.tell("/tokens") != "0" && System.nanoTime() - began < 5_000_000_000) Thread.sleep(20)
      assertEquals("0", other.tell("/tokens"))
    }
  }

  @Test fun `a machine with a new key is known by the device the phone had there`() {
    host.tell("/new-key")
    val again = phone.pair(target).machine!!
    assertEquals(200, phone.get(again, "/api/echo").status)
    assertEquals(1, phone.transport.machines().size)
  }

  @Test fun `a claim answered with what cannot be read ends the call alone`() {
    for (what in listOf("deep" to "cut", "large" to "large")) {
      host.tell("/claims-${what.first}")
      assertEquals(what.second, why { phone.pair(target) })
    }
    host.tell("/claims-true")
    assertEquals(200, phone.get(machine, "/api/echo").status)
  }

  @Test fun `a pairing stopped on its way leaves none, or is told of`() {
    val new = Phone(folder.newFolder())
    for (after in listOf(0L, 1, 2, 4, 8, 16)) {
      val end = why { new.wait<Paired> { id, done -> new.transport.pair(id, target, "TESTAPP2", "New", done); Thread.sleep(after); new.transport.cancel(id) } }
      assertEquals(end, if (end == "nothing") 1 else 0, new.transport.machines().size)
      if (end == "nothing") new.transport.forget(machine.id) else assertEquals("cancelled", end)
    }
  }

  @Test fun `a phone that is full says so, and keeps what it had`() {
    phone.full = true
    assertEquals("unsaved", why { phone.transport.keep(machine.id, listOf(host.origin), null) })
    assertEquals("unsaved", why { phone.transport.forget(machine.id) })
    assertEquals(200, phone.get(machine, "/api/echo").status)
  }

  @Test fun `a pairing that cannot be written down is given back`() {
    val new = Phone(folder.newFolder()).apply { full = true }
    host.tell("/revoke")
    assertEquals("unsaved", why { new.pair(target) })
    val began = System.nanoTime()
    while (host.tell("/tokens") != "0" && System.nanoTime() - began < 5_000_000_000) Thread.sleep(20)
    assertEquals("0", host.tell("/tokens"))
  }

  @Test fun `a machine let go leaves nothing behind`() {
    val file = phone.get(machine, "/api/picture", file = true).file!!
    phone.transport.connect("one", machine.id, host.origin, "/api/runs/socket")
    phone.next()
    phone.transport.forget(machine.id)
    assertEquals("cancelled", phone.next()["end"])
    assertFalse(file.exists())
    assertEquals("[]", String(phone.kept!!))
    assertEquals("unknown", why { phone.get(machine, "/api/echo") })
  }

  @Test fun `what is written down and cannot be read is no machine, and is written over`() {
    phone.kept = "half a li".toByteArray()
    phone.restart()
    assertEquals(0, phone.transport.machines().size)
    assertEquals(machine.id, phone.pair(target).machine!!.id)
  }

  @Test fun `a token moved to another machine's row opens nothing`() {
    phone.kept = String(phone.kept!!).replace("test-machine", "other-machine").toByteArray()
    phone.restart()
    assertEquals(listOf("other-machine" to false), phone.transport.machines().map { it.first.id to it.second })
  }

  companion object {
    private lateinit var host: Host
    @BeforeClass @JvmStatic fun up() { host = Host("host.mjs") }
    @AfterClass @JvmStatic fun down() = host.close()
  }
}
