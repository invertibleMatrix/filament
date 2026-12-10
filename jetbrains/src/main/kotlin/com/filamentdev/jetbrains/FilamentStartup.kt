package com.filamentdev.jetbrains

import com.intellij.openapi.project.Project
import com.intellij.openapi.startup.ProjectActivity

/** As a project opens: Filament readied behind the IDE (FilamentSetup `prepare`, once an IDE run). */
class FilamentStartup : ProjectActivity {
    override suspend fun execute(project: Project) = FilamentSetup.prepare()
}
