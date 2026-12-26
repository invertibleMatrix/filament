package com.filamentdev.transport

import android.content.ComponentCallbacks
import android.content.Context
import android.content.res.Configuration
import android.view.ViewGroup
import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition

// Android can resize text without resuming the activity. React Native only refreshes
// the JS font scale on resume, and the root view can keep its previous measurements.
class TextScaleModule : Module(), ComponentCallbacks {
  private var context: Context? = null
  private var scale = 1f

  override fun definition() = ModuleDefinition {
    Name("FilamentTextScale")
    Events("change")

    OnCreate {
      val application = requireNotNull(appContext.reactContext).applicationContext
      context = application
      scale = application.resources.configuration.fontScale
      application.registerComponentCallbacks(this@TextScaleModule)
    }

    Function("current") { context?.resources?.configuration?.fontScale ?: scale }

    OnDestroy {
      context?.unregisterComponentCallbacks(this@TextScaleModule)
      context = null
    }
  }

  override fun onConfigurationChanged(config: Configuration) {
    if (context == null || config.fontScale == scale) return
    scale = config.fontScale
    val content = appContext.currentActivity?.findViewById<ViewGroup>(android.R.id.content)
    content?.post { content.getChildAt(0)?.requestLayout() }
    sendEvent("change", mapOf("scale" to scale))
  }

  override fun onLowMemory() = Unit
}
