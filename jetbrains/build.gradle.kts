import org.jetbrains.kotlin.gradle.dsl.JvmTarget

plugins {
    id("org.jetbrains.kotlin.jvm") version "2.5.0"
    id("org.jetbrains.intellij.platform") version "2.20.1"
}

group = "com.filamentdev"
version = providers.gradleProperty("pluginVersion").get()

repositories {
    mavenCentral()
    intellijPlatform {
        defaultRepositories()
    }
}

// The IDE the plugin is built and run against: an installed one where `filament.localIde` names its folder (in
// ~/.gradle/gradle.properties, or -Pfilament.localIde=<folder>), so nothing is downloaded; else IntelliJ IDEA.
val localIde = providers.gradleProperty("filament.localIde")

dependencies {
    intellijPlatform {
        if (localIde.isPresent) local(localIde.get()) else create("IU", providers.gradleProperty("platformVersion").get())
        bundledPlugin("com.intellij.modules.jcef")
        bundledPlugin("org.jetbrains.plugins.terminal")
        bundledPlugin("com.intellij.mcpServer")
    }
}

// The 2026.3 platform runs on Java 25 (its JetBrains Runtime), and its own classes target it.
kotlin {
    compilerOptions {
        jvmTarget.set(JvmTarget.JVM_25)
    }
}

java {
    sourceCompatibility = JavaVersion.VERSION_25
    targetCompatibility = JavaVersion.VERSION_25
}

intellijPlatform {
    buildSearchableOptions = false
    instrumentCode = false
    pluginConfiguration {
        version = project.version.toString()
        ideaVersion {
            sinceBuild = "263"
            untilBuild = provider { null }
        }
    }
}
