package com.jiegex.vela.tv

import android.content.Context
import android.graphics.Canvas
import android.graphics.LinearGradient
import android.graphics.Paint
import android.graphics.Path
import android.graphics.Shader
import android.util.AttributeSet
import android.widget.FrameLayout

/**
 * Draws the VELA sea-breeze mist-white live drawer.
 * The continuous champagne sail contour is intentionally kept as the defining silhouette.
 */
class LiveDrawerFrame @JvmOverloads constructor(
    context: Context,
    attrs: AttributeSet? = null
) : FrameLayout(context, attrs) {
    private val sailPath = Path()
    private val shadowPath = Path()
    private val fillPaint = Paint(Paint.ANTI_ALIAS_FLAG).apply {
        style = Paint.Style.FILL
    }
    private val shadowPaint = Paint(Paint.ANTI_ALIAS_FLAG).apply {
        style = Paint.Style.FILL
        color = 0x160D2636
    }
    private val edgePaint = Paint(Paint.ANTI_ALIAS_FLAG).apply {
        style = Paint.Style.STROKE
        strokeWidth = 1f / resources.displayMetrics.density
        strokeCap = Paint.Cap.ROUND
        strokeJoin = Paint.Join.ROUND
    }
    private val innerGlowPaint = Paint(Paint.ANTI_ALIAS_FLAG).apply {
        style = Paint.Style.STROKE
        strokeWidth = 0.55f / resources.displayMetrics.density
        strokeCap = Paint.Cap.ROUND
        strokeJoin = Paint.Join.ROUND
        color = 0x66FFFFFF
    }

    init {
        setWillNotDraw(false)
    }

    override fun onSizeChanged(w: Int, h: Int, oldw: Int, oldh: Int) {
        super.onSizeChanged(w, h, oldw, oldh)
        sailPath.reset()
        shadowPath.reset()
        if (w <= 0 || h <= 0) return
        val width = w.toFloat()
        val height = h.toFloat()
        val density = resources.displayMetrics.density
        val inset = 34f * density

        // A quiet pearl-to-mist gradient gives the light surface depth without looking glossy.
        fillPaint.shader = LinearGradient(
            0f, 0f, width * 0.82f, height,
            intArrayOf(0xFFF9FCFB.toInt(), 0xFFF1F6F5.toInt(), 0xFFEAF2F1.toInt()),
            floatArrayOf(0f, 0.58f, 1f),
            Shader.TileMode.CLAMP
        )
        edgePaint.shader = LinearGradient(
            0f, 0f, 0f, height,
            intArrayOf(0xFFE8C99C.toInt(), 0xFFD8B17C.toInt(), 0xFFF2DEB9.toInt()),
            floatArrayOf(0f, 0.52f, 1f),
            Shader.TileMode.CLAMP
        )

        // Keep the left edge quiet and let the lower-right sail sweep feel slightly more organic.
        sailPath.moveTo(0f, 0f)
        sailPath.lineTo(width - inset, 0f)
        sailPath.cubicTo(width - 7f * density, height * 0.15f, width - 1f * density, height * 0.37f, width - 4f * density, height * 0.53f)
        sailPath.cubicTo(width - 8f * density, height * 0.74f, width - 19f * density, height * 0.91f, width - inset, height)
        sailPath.lineTo(0f, height)
        sailPath.close()

        // A tiny offset silhouette creates separation from the video without a heavy card shadow.
        shadowPath.set(sailPath)
        shadowPath.offset(0f, 1.4f * density)
        invalidate()
    }

    override fun onDraw(canvas: Canvas) {
        super.onDraw(canvas)
        if (!sailPath.isEmpty) {
            canvas.drawPath(shadowPath, shadowPaint)
            canvas.drawPath(sailPath, fillPaint)
        }
    }

    override fun dispatchDraw(canvas: Canvas) {
        if (sailPath.isEmpty) {
            super.dispatchDraw(canvas)
            return
        }
        val save = canvas.save()
        canvas.clipPath(sailPath)
        super.dispatchDraw(canvas)
        canvas.restoreToCount(save)

        // The outer champagne hairline remains continuous; a restrained pearl glint softens its inner edge.
        canvas.drawPath(sailPath, edgePaint)
        canvas.drawPath(sailPath, innerGlowPaint)
    }
}
