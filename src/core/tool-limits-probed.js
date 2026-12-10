// @ts-check
// Each coding agent's tool limits by the version its program was probed on (src/core/tool-limits.js), written by
// `node scripts/tool-limits.mjs --write` from the parity probes' records in test/fixtures/agent-traits: never by hand.

/** @type {Readonly<Record<string, readonly import("./tool-limits.js").ProbedLimits[]>>} */
export const PROBED_TOOL_LIMITS = Object.freeze({
  "antigravity-acp": [
    {
      "version": "1.5.15",
      "limits": {
        "names": {
          "max": 64,
          "prefix": "mcp_<server>_",
          "past": "left out",
          "chars": {
            ".": "left out",
            "-": "kept",
            "A": "kept"
          }
        },
        "description": {
          "max": null,
          "deferredMax": null,
          "past": null,
          "liftedBy": null
        },
        "schema": {
          "drops": [],
          "wholeUpTo": 56863,
          "past": "left out",
          "liftedBy": null
        },
        "deferral": null,
        "budget": {
          "bytes": 59552,
          "overhead": 3,
          "sharedWithSkills": true,
          "prefixCounted": false,
          "skills": {
            "folders": [
              "<workspace>/.agents/skills",
              "<workspace>/.agent/skills",
              "<added folder>/.agents/skills",
              "<added folder>/.agent/skills",
              "<gemini-dir>/config/skills",
              "<gemini-dir>/skills",
              "<gemini-dir>/<app-data-dir>/skills",
              "<gemini-dir>/<app-data-dir>/builtin/skills"
            ],
            "line": "- <name> (<path>): <description>",
            "perLine": 7
          }
        },
        "results": {
          "wholeUpTo": 10313,
          "past": "saved to a file",
          "liftedBy": null
        },
        "binary": {
          "image": "inline",
          "audio": "dropped",
          "pdf": "inline",
          "blob": "file"
        },
        "calls": {
          "silentMs": 180000,
          "progressMs": 180000,
          "asksProgress": true,
          "progressHolds": false,
          "over": "streamable HTTP",
          "liftedBy": null
        }
      }
    },
    {
      "version": "1.5.22",
      "limits": {
        "names": {
          "max": 64,
          "prefix": "mcp_<server>_",
          "past": "left out",
          "chars": {
            ".": "left out",
            "-": "kept",
            "A": "kept"
          }
        },
        "description": {
          "max": null,
          "deferredMax": null,
          "past": null,
          "liftedBy": null
        },
        "schema": {
          "drops": [],
          "wholeUpTo": 56863,
          "past": "left out",
          "liftedBy": null
        },
        "deferral": null,
        "budget": {
          "bytes": 59552,
          "overhead": 3,
          "sharedWithSkills": true,
          "prefixCounted": false,
          "skills": {
            "folders": [
              "<workspace>/.agents/skills",
              "<workspace>/.agent/skills",
              "<added folder>/.agents/skills",
              "<added folder>/.agent/skills",
              "<gemini-dir>/config/skills",
              "<gemini-dir>/skills",
              "<gemini-dir>/<app-data-dir>/skills",
              "<gemini-dir>/<app-data-dir>/builtin/skills"
            ],
            "line": "- <name> (<path>): <description>",
            "perLine": 7
          }
        },
        "results": {
          "wholeUpTo": 10313,
          "past": "saved to a file",
          "liftedBy": null
        },
        "binary": {
          "image": "inline",
          "audio": "dropped",
          "pdf": "inline",
          "blob": "file"
        },
        "calls": {
          "silentMs": 180000,
          "progressMs": 180000,
          "asksProgress": true,
          "progressHolds": false,
          "over": "streamable HTTP",
          "liftedBy": null
        }
      }
    },
    {
      "version": "1.5.23",
      "limits": {
        "names": {
          "max": 64,
          "prefix": "mcp_<server>_",
          "past": "left out",
          "chars": {
            ".": "left out",
            "-": "kept",
            "A": "kept"
          }
        },
        "description": {
          "max": null,
          "deferredMax": null,
          "past": null,
          "liftedBy": null
        },
        "schema": {
          "drops": [],
          "wholeUpTo": 56863,
          "past": "left out",
          "liftedBy": null
        },
        "deferral": null,
        "budget": {
          "bytes": 59552,
          "overhead": 3,
          "sharedWithSkills": true,
          "prefixCounted": false,
          "skills": {
            "folders": [
              "<workspace>/.agents/skills",
              "<workspace>/.agent/skills",
              "<added folder>/.agents/skills",
              "<added folder>/.agent/skills",
              "<gemini-dir>/config/skills",
              "<gemini-dir>/skills",
              "<gemini-dir>/<app-data-dir>/skills",
              "<gemini-dir>/<app-data-dir>/builtin/skills"
            ],
            "line": "- <name> (<path>): <description>",
            "perLine": 7
          }
        },
        "results": {
          "wholeUpTo": 10313,
          "past": "saved to a file",
          "liftedBy": null
        },
        "binary": {
          "image": "inline",
          "audio": "dropped",
          "pdf": "inline",
          "blob": "file"
        },
        "calls": {
          "silentMs": 180000,
          "progressMs": 180000,
          "asksProgress": true,
          "progressHolds": false,
          "over": "streamable HTTP",
          "liftedBy": null
        }
      }
    }
  ],
  "claude-code": [
    {
      "version": "0.93.0",
      "limits": {
        "names": {
          "max": 128,
          "prefix": "mcp__<server>__",
          "past": "left out",
          "chars": {
            ".": "_",
            "-": "kept",
            "A": "kept"
          }
        },
        "description": {
          "max": 4096,
          "deferredMax": 16384,
          "past": "tail cut",
          "liftedBy": [
            "env"
          ]
        },
        "schema": {
          "drops": [],
          "wholeUpTo": null,
          "past": null,
          "liftedBy": null
        },
        "deferral": {
          "via": "ToolSearch's select, the tool then declared",
          "whole": false
        },
        "budget": null,
        "results": {
          "wholeUpTo": 50000,
          "past": "saved to a file",
          "liftedBy": null
        },
        "binary": {
          "image": "inline",
          "audio": "file",
          "pdf": "file",
          "blob": "file"
        },
        "calls": {
          "silentMs": 60000,
          "progressMs": null,
          "asksProgress": true,
          "progressHolds": true,
          "over": "streamable HTTP",
          "liftedBy": null
        }
      }
    },
    {
      "version": "0.114.0",
      "limits": {
        "names": {
          "max": 128,
          "prefix": "mcp__<server>__",
          "past": "left out",
          "chars": {
            ".": "_",
            "-": "kept",
            "A": "kept"
          }
        },
        "description": {
          "max": 4096,
          "deferredMax": 16384,
          "past": "tail cut",
          "liftedBy": [
            "env"
          ]
        },
        "schema": {
          "drops": [],
          "wholeUpTo": null,
          "past": null,
          "liftedBy": null
        },
        "deferral": {
          "via": "ToolSearch's select, the tool then declared",
          "whole": false
        },
        "budget": null,
        "results": {
          "wholeUpTo": 50000,
          "past": "saved to a file",
          "liftedBy": null
        },
        "binary": {
          "image": "inline",
          "audio": "file",
          "pdf": "file",
          "blob": "file"
        },
        "calls": {
          "silentMs": 60000,
          "progressMs": null,
          "asksProgress": true,
          "progressHolds": true,
          "over": "streamable HTTP",
          "liftedBy": null
        }
      }
    }
  ],
  "codex": [
    {
      "version": "0.163.0",
      "limits": {
        "names": {
          "max": 128,
          "prefix": "mcp__<server>__",
          "past": "cut",
          "chars": {
            ".": "_",
            "-": "_",
            "A": "kept"
          }
        },
        "description": {
          "max": null,
          "deferredMax": null,
          "past": null,
          "liftedBy": null
        },
        "schema": {
          "drops": [
            "$defs",
            "format",
            "pattern",
            "minimum",
            "maximum",
            "default",
            "minItems",
            "uniqueItems",
            "examples",
            "title"
          ],
          "wholeUpTo": 45691,
          "past": "untyped",
          "liftedBy": [
            "server"
          ]
        },
        "deferral": {
          "via": "exec's ALL_TOOLS",
          "whole": true
        },
        "budget": null,
        "results": {
          "wholeUpTo": 40000,
          "past": "middle cut",
          "liftedBy": [
            "pragmaAndConfig"
          ]
        },
        "binary": {
          "image": "inline",
          "audio": "dropped",
          "pdf": "text",
          "blob": "text"
        },
        "calls": {
          "silentMs": 300000,
          "progressMs": 300000,
          "asksProgress": true,
          "progressHolds": false,
          "over": "streamable HTTP",
          "liftedBy": [
            "server"
          ]
        }
      }
    }
  ],
  "cursor": [
    {
      "version": "2026.09.10-fd3934a",
      "limits": {
        "names": {
          "max": 200,
          "prefix": "",
          "past": "whole",
          "chars": {
            ".": "kept",
            "-": "kept",
            "A": "kept"
          }
        },
        "description": {
          "max": null,
          "deferredMax": null,
          "past": null,
          "liftedBy": null
        },
        "schema": {
          "drops": [],
          "wholeUpTo": null,
          "past": null,
          "liftedBy": null
        },
        "deferral": null,
        "budget": null,
        "results": {
          "wholeUpTo": 40000,
          "past": "saved to a file",
          "liftedBy": null
        },
        "binary": {
          "image": "inline",
          "audio": "text",
          "pdf": "dropped",
          "blob": "dropped"
        },
        "calls": {
          "silentMs": 60000,
          "progressMs": 60000,
          "asksProgress": false,
          "progressHolds": false,
          "over": "streamable HTTP",
          "liftedBy": null
        }
      }
    }
  ],
  "github-copilot-cli": [
    {
      "version": "1.0.114",
      "limits": {
        "names": {
          "max": 64,
          "prefix": "<server>-",
          "past": "cut",
          "chars": {
            ".": "-",
            "-": "kept",
            "A": "kept"
          }
        },
        "description": {
          "max": null,
          "deferredMax": null,
          "past": null,
          "liftedBy": null
        },
        "schema": {
          "drops": [
            "format",
            "pattern",
            "minimum",
            "maximum",
            "minItems",
            "uniqueItems"
          ],
          "wholeUpTo": null,
          "past": null,
          "liftedBy": null
        },
        "deferral": {
          "via": "tool_search",
          "whole": true
        },
        "budget": null,
        "results": {
          "wholeUpTo": 20313,
          "past": "saved to a file",
          "liftedBy": [
            "threshold",
            "thresholdAndMax"
          ]
        },
        "binary": {
          "image": "inline",
          "audio": "dropped",
          "pdf": "inline",
          "blob": "dropped"
        },
        "calls": {
          "silentMs": 180000,
          "progressMs": null,
          "asksProgress": true,
          "progressHolds": true,
          "over": "streamable HTTP",
          "liftedBy": null
        }
      }
    }
  ],
  "glm-acp-agent": [
    {
      "version": "1.17.1",
      "limits": {
        "names": {
          "max": 64,
          "prefix": "",
          "past": "cut",
          "chars": {
            ".": "_",
            "-": "kept",
            "A": "kept"
          }
        },
        "description": {
          "max": null,
          "deferredMax": null,
          "past": null,
          "liftedBy": null
        },
        "schema": {
          "drops": [],
          "wholeUpTo": null,
          "past": null,
          "liftedBy": null
        },
        "deferral": null,
        "budget": null,
        "results": {
          "wholeUpTo": null,
          "past": null,
          "liftedBy": null
        },
        "binary": {
          "image": "dropped",
          "audio": "dropped",
          "pdf": "dropped",
          "blob": "dropped"
        },
        "calls": {
          "silentMs": 120000,
          "progressMs": 120000,
          "asksProgress": false,
          "progressHolds": false,
          "over": "streamable HTTP",
          "liftedBy": null
        }
      }
    }
  ],
  "grok-build": [
    {
      "version": "1.0.96",
      "limits": {
        "names": {
          "max": 207,
          "prefix": "<server>__",
          "past": "whole",
          "chars": {
            ".": "left out",
            "-": "kept",
            "A": "kept"
          }
        },
        "description": {
          "max": 2033,
          "deferredMax": 2033,
          "past": "tail cut",
          "liftedBy": null
        },
        "schema": {
          "drops": [],
          "wholeUpTo": null,
          "past": null,
          "liftedBy": null
        },
        "deferral": {
          "via": "search_tool",
          "whole": false
        },
        "budget": null,
        "results": {
          "wholeUpTo": 20000,
          "past": "saved to a file",
          "liftedBy": null
        },
        "binary": {
          "image": "text",
          "audio": "dropped",
          "pdf": "text",
          "blob": "text"
        },
        "calls": {
          "silentMs": null,
          "progressMs": null,
          "asksProgress": true,
          "progressHolds": false,
          "over": "streamable HTTP",
          "liftedBy": null
        }
      }
    },
    {
      "version": "2.0.15",
      "limits": {
        "names": {
          "max": 200,
          "prefix": "",
          "past": "whole",
          "chars": {
            ".": "kept",
            "-": "kept",
            "A": "kept"
          }
        },
        "description": {
          "max": null,
          "deferredMax": null,
          "past": null,
          "liftedBy": null
        },
        "schema": {
          "drops": [],
          "wholeUpTo": 845222,
          "past": "left out",
          "liftedBy": null
        },
        "deferral": {
          "via": "GetMcpTools",
          "whole": true
        },
        "budget": null,
        "results": {
          "wholeUpTo": 40000,
          "past": "saved to a file",
          "liftedBy": null
        },
        "binary": {
          "image": "inline",
          "audio": "dropped",
          "pdf": "dropped",
          "blob": "dropped"
        },
        "calls": {
          "silentMs": 304000,
          "progressMs": null,
          "asksProgress": true,
          "progressHolds": true,
          "over": "streamable HTTP",
          "liftedBy": null
        }
      }
    }
  ]
});
