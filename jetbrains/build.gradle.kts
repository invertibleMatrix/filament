import org.jetbrains.intellij.platform.gradle.IntelliJPlatformType
import org.jetbrains.intellij.platform.gradle.models.ProductRelease
import org.jetbrains.kotlin.gradle.dsl.JvmDefaultMode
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
        bundledPlugin("com.intellij.mcpServer")
        pluginVerifier()
    }
    // The `terminal` content module, packaged into the plugin's lib/modules. Run time alone: it builds on the plugin's
    // own classes, never they on it (FilamentTerminal).
    runtimeOnly(project(":terminal"))
}

// The 2026.3 platform runs on Java 25 (its JetBrains Runtime), and its own classes target it. An interface's default
// methods stay the interface's: no bridges in the plugin's classes, which the Plugin Verifier would read as the plugin
// overriding the platform's experimental and deprecated ones.
kotlin {
    compilerOptions {
        jvmTarget.set(JvmTarget.JVM_25)
        jvmDefault.set(JvmDefaultMode.NO_COMPATIBILITY)
    }
}

java {
    sourceCompatibility = JavaVersion.VERSION_25
    targetCompatibility = JavaVersion.VERSION_25
}

// The installers of Filament's server build, carried in the plugin (FilamentSetup): a computer runs the script this
// plugin was built and checked with, never one fetched as it runs. Each checks what it downloads by its release's SHA-512.
tasks.processResources {
    from(rootProject.file("../scripts")) {
        include("install.ps1", "install.sh")
        into("installer")
    }
}

intellijPlatform {
    buildSearchableOptions = false
    instrumentCode = false
    pluginConfiguration {
        version = project.version.toString()
        ideaVersion {
            sinceBuild = providers.gradleProperty("sinceBuild")
            untilBuild = provider { null }
        }
    }
    // The IDEs `verifyPlugin` checks the plugin against: the installed one named (filament.localIde), else the
    // IntelliJ-based IDEs it is offered for (`filament.verifyIdes`, their product codes, picks some: CI checks one a
    // job), each at its newest release from the first build it takes.
    pluginVerification {
        ides {
            if (localIde.isPresent) {
                local(localIde.get())
            } else {
                val offered = listOf(
                    IntelliJPlatformType.IntellijIdeaUltimate,
                    IntelliJPlatformType.Rider,
                    IntelliJPlatformType.PyCharmProfessional,
                    IntelliJPlatformType.WebStorm,
                    IntelliJPlatformType.GoLand,
                    IntelliJPlatformType.CLion,
                    IntelliJPlatformType.PhpStorm,
                    IntelliJPlatformType.RubyMine,
                )
                val picked = providers.gradleProperty("filament.verifyIdes").orNull?.split(',')?.map { it.trim() }?.filter { it.isNotEmpty() }
                select {
                    types = if (picked == null) offered else offered.filter { it.code in picked }
                    channels = listOf(ProductRelease.Channel.RELEASE)
                    sinceBuild = providers.gradleProperty("sinceBuild")
                }
            }
        }
    }
    // Signed and published from CI alone, with what its secrets hold: nothing here names a key.
    signing {
        certificateChain = providers.environmentVariable("CERTIFICATE_CHAIN")
        privateKey = providers.environmentVariable("PRIVATE_KEY")
        password = providers.environmentVariable("PRIVATE_KEY_PASSWORD")
    }
    publishing {
        token = providers.environmentVariable("PUBLISH_TOKEN")
    }
}
