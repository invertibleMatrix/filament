import org.jetbrains.kotlin.gradle.dsl.JvmDefaultMode
import org.jetbrains.kotlin.gradle.dsl.JvmTarget

// The plugin's `terminal` content module (filament-jetbrains.terminal.xml): the IDE's Terminal, through the tab API of
// its frontend module, which a plugin reaches from a content module alone. Built against the plugin's own IDE (its
// root project's), and packaged by the root into the plugin's lib/modules.
plugins {
    id("org.jetbrains.kotlin.jvm")
    id("org.jetbrains.intellij.platform.module")
}

repositories {
    mavenCentral()
    intellijPlatform {
        defaultRepositories()
    }
}

dependencies {
    // FilamentTerminal, the extension it gives; the plugin's own classes reach the module at run time.
    compileOnly(project(":"))
    intellijPlatform {
        bundledPlugin("org.jetbrains.plugins.terminal")
        bundledModule("intellij.terminal.frontend")
    }
}

// As the plugin's own classes (../build.gradle.kts).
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
