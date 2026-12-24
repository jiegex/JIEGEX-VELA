package com.jiegex.vela.tv

import android.content.Context
import android.graphics.Canvas
import android.graphics.LinearGradient
import android.graphics.Paint
import android.graphics.Path
import android.graphics.Shader
import android.util.AttributeSet
import android.widget.FrameLayout

/** Draws a lightweight sail-shaped live drawer with a continuous champagne contour. */
class LiveDrawerFrame @JvmOverloads constructor(
    context: Context,
    attrs: AttributeSet? = null
) : FrameLayout(context, attrs) {
    private val sailPath = Path()
    private val fillPaint = Paint(Paint.ANTI_ALIAS_FLAG).apply {
        style = Paint.Style.FILL
        color = 0xFFF2F7F6.toInt()
    }
    private val edgePaint = Paint(Paint.ANTI_ALIAS_FLAG).apply {
        style = Paint.Style.STROKE
        strokeWidth = 1f / resources.displayMetrics.density
        strokeCap = Paint.Cap.ROUND
        strokeJoin = Paint.Join.ROUND
    }

    init {
        setWillNotDraw(false)
    }

    override fun onSizeChanged(w: Int, h: Int, oldw: Int, oldh: Int) {
        super.onSizeChanged(w, h, oldw, oldh)
        sailPath.reset()
        if (w <= 0 || h <= 0) return
        val width = w.toFloat()
        val height = h.toFloat()
        val inset = 34f * resources.displayMetrics.density
        edgePaint.shader = LinearGradient(
            0f, 0f, 0f, height,
            intArrayOf(0xFFE8C99C.toInt(), 0xFFD8B17C.toInt(), 0xFFF2DEB9.toInt()),
            floatArrayOf(0f, 0.52f, 1f),
            Shader.TileMode.CLAMP
        )
        sailPath.moveTo(0f, 0f)
        sailPath.lineTo(width - inset, 0f)
        sailPath.cubicTo(width - 8f, height * 0.16f, width - 2f, height * 0.36f, width - 5f, height * 0.52f)
        sailPath.cubicTo(width - 7f, height * 0.72f, width - 20f, height * 0.90f, width - inset, height)
        sailPath.lineTo(0f, height)
        sailPath.close()
        invalidate()
    }

    override fun onDraw(canvas: Canvas) {
        super.onDraw(canvas)
        if (!sailPath.isEmpty) canvas.drawPath(sailPath, fillPaint)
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
        canvas.drawPath(sailPath, edgePaint)
    }
}
