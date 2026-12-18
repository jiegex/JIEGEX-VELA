package com.jiegex.vela.tv
import android.view.View
import java.lang.ref.WeakReference
/** Single-owner focus memory. Native focusSearch remains the primary D-pad engine. */
class FocusCoordinator {
 data class FocusSnapshot(val region:String,val viewId:Int)
 private data class ModalFrame(val root:WeakReference<View>,val returnTarget:WeakReference<View>)
 private val remembered=LinkedHashMap<String,WeakReference<View>>()
 private val modals=ArrayDeque<ModalFrame>()
 var activeRegion:String="main"; private set
 val modalDepth:Int get()=modals.size
 fun remember(view:View,region:String="main"){
  if(view.isShown&&view.isFocusable&&view.isEnabled){remembered[region]=WeakReference(view);activeRegion=region}
 }
 fun pushModal(root:View,returnTarget:View?){modals.addLast(ModalFrame(WeakReference(root),WeakReference(returnTarget)));activeRegion="modal"}
 fun popModal():View?{
  if(modals.isEmpty())return null
  val frame=modals.removeLast();val target=frame.returnTarget.get()
  activeRegion=if(modals.isEmpty())"main" else "modal"
  return target?.takeIf{it.isShown&&it.isEnabled&&it.isFocusable}
 }
 fun restore(region:String="main",fallback:View?=null):Boolean{
  val target=remembered[region]?.get()?.takeIf{it.isShown&&it.isEnabled&&it.isFocusable}
   ?:fallback?.takeIf{it.isShown&&it.isEnabled&&it.isFocusable}?:return false
  activeRegion=region;return target.requestFocus()
 }
 fun directionalTarget(current:View,direction:Int):View?=current.focusSearch(direction)?.takeIf{it.isShown&&it.isEnabled&&it.isFocusable}
 fun snapshot(region:String=activeRegion):FocusSnapshot?{val v=remembered[region]?.get()?:return null;return FocusSnapshot(region,v.id)}
 fun clear(region:String?=null){if(region==null)remembered.clear() else remembered.remove(region);if(region==null||region==activeRegion)activeRegion="main"}
}