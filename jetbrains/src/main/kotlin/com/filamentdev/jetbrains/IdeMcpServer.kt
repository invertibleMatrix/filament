package com.filamentdev.jetbrains

import com.intellij.mcpserver.settings.McpServerSettings

/**
 * The IDE's own MCP server (JetBrains' mcpserver plugin) as its settings say: whether it is on, and its port — the one
 * it bound, which it writes back there as it starts. Only loaded where that plugin is (FilamentIdeTools.available).
 */
internal object IdeMcpServer {
    data class State(val enabled: Boolean, val port: Int)

    fun state(): State = McpServerSettings.getInstance().let { State(it.enableMcpServer, it.mcpServerPort) }
}
