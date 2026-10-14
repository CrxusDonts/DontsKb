package com.ddonts.dontskb.mobile

import android.hardware.display.DisplayManager
import android.os.Handler
import android.os.Looper
import android.view.Surface
import android.view.View
import androidx.appcompat.app.AppCompatActivity
import androidx.lifecycle.Lifecycle
import androidx.lifecycle.lifecycleScope
import androidx.lifecycle.repeatOnLifecycle
import androidx.window.layout.FoldingFeature
import androidx.window.layout.WindowInfoTracker
import androidx.window.layout.WindowMetricsCalculator
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.awaitCancellation
import kotlinx.coroutines.flow.collect
import kotlinx.coroutines.launch
import org.json.JSONObject

/** Window-space dp profiles. IME-resized WebView dimensions are deliberately not used. */
internal class MobileWindowMonitor(
    private val activity: AppCompatActivity,
    private val emit: (JSONObject) -> Unit,
) {
    private var ready = false
    private var active = false
    private var feature: FoldingFeature? = null
    private var lastProfile: String? = null
    private val calculator = WindowMetricsCalculator.getOrCreate()

    init {
        activity.lifecycleScope.launch {
            activity.repeatOnLifecycle(Lifecycle.State.STARTED) {
                active = true
                feature = null
                lastProfile = null
                val decor = activity.window.decorView
                val layoutListener = View.OnLayoutChangeListener { _, _, _, _, _, _, _, _, _ -> publish() }
                val displays = activity.getSystemService(DisplayManager::class.java)
                val displayListener = object : DisplayManager.DisplayListener {
                    override fun onDisplayAdded(displayId: Int) {}
                    override fun onDisplayRemoved(displayId: Int) {}
                    // A 180-degree rotation can preserve the layout width and height.
                    override fun onDisplayChanged(displayId: Int) { publish() }
                }
                decor.addOnLayoutChangeListener(layoutListener)
                displays.registerDisplayListener(displayListener, Handler(Looper.getMainLooper()))
                try {
                    publish()
                    launch {
                        try {
                            WindowInfoTracker.getOrCreate(activity).windowLayoutInfo(activity).collect { info ->
                                feature = info.displayFeatures.filterIsInstance<FoldingFeature>().firstOrNull()
                                publish()
                            }
                        } catch (error: Exception) {
                            if (error is CancellationException) throw error
                            // Missing/vendor-unsupported folding metadata keeps ordinary window layout usable.
                            feature = null
                            publish()
                        }
                    }
                    awaitCancellation()
                } finally {
                    active = false
                    decor.removeOnLayoutChangeListener(layoutListener)
                    displays.unregisterDisplayListener(displayListener)
                }
            }
        }
    }

    /** Called on the UI thread after the Web listeners are installed. */
    fun onReady() {
        ready = true
        lastProfile = null
        publish()
    }

    private fun publish() {
        if (!ready || !active) return
        val bounds = calculator.computeCurrentWindowMetrics(activity).bounds
        val width = bounds.width()
        val height = bounds.height()
        val density = activity.resources.displayMetrics.density.toDouble()
        if (width <= 0 || height <= 0 || density <= 0) return
        @Suppress("DEPRECATION")
        val rotation = when (activity.windowManager.defaultDisplay.rotation) {
            Surface.ROTATION_90 -> 90
            Surface.ROTATION_180 -> 180
            Surface.ROTATION_270 -> 270
            else -> 0
        }
        val fold = feature?.let { fold ->
            val rect = fold.bounds
            // FoldingFeature bounds are already relative to the app window, including zero-thickness folds.
            if (rect.left < 0 || rect.top < 0 || rect.right > width || rect.bottom > height ||
                rect.width() < 0 || rect.height() < 0 || (rect.width() == 0 && rect.height() == 0)) {
                null
            } else {
                JSONObject()
                    .put("x", rect.left / density).put("y", rect.top / density)
                    .put("width", rect.width() / density).put("height", rect.height() / density)
                    .put("orientation", if (fold.orientation == FoldingFeature.Orientation.HORIZONTAL) "horizontal" else "vertical")
                    .put("state", if (fold.state == FoldingFeature.State.HALF_OPENED) "half-opened" else "flat")
                    .put("separating", fold.isSeparating)
                    .put("occluding", fold.occlusionType == FoldingFeature.OcclusionType.FULL)
            }
        }
        val profile = JSONObject()
            .put("width", width / density).put("height", height / density)
            .put("orientation", if (width > height) "landscape" else "portrait")
            .put("rotation", rotation).put("fold", fold ?: JSONObject.NULL)
        val serialized = profile.toString()
        if (serialized == lastProfile) return
        lastProfile = serialized
        emit(profile)
    }
}
