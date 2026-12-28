// The phone's connection (modules/filament-transport, its Android core) run as plain Java, against the test machine
// beside: no Android tools, no phone. The versions are the ones React Native builds the app with.
plugins {
  kotlin("jvm") version "2.2.0"
}

repositories { mavenCentral() }

val app = file("../../..")
layout.buildDirectory = file("$app/node_modules/.cache/transport-jvm")

kotlin { jvmToolchain(17) }

sourceSets {
  main { kotlin.srcDir("$app/modules/filament-transport/android/src/core/java") }
  test { kotlin.srcDir(".").include("*.kt") }
}

dependencies {
  implementation("com.squareup.okhttp3:okhttp:4.9.2")
  implementation("org.json:json:20250517") // Android has its own.
  testImplementation("junit:junit:4.13.2")
}

tasks.test {
  workingDir = app
  outputs.upToDateWhen { false }
  testLogging {
    events("failed")
    exceptionFormat = org.gradle.api.tasks.testing.logging.TestExceptionFormat.FULL
    showStackTraces = false
    showCauses = true
    showStandardStreams = true
  }
}
