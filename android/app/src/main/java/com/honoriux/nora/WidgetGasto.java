package com.honoriux.nora;

import android.appwidget.AppWidgetManager;
import android.appwidget.AppWidgetProvider;
import android.content.ComponentName;
import android.content.Context;
import android.content.Intent;
import android.os.Bundle;
import android.view.View;
import android.widget.RemoteViews;

import org.json.JSONObject;

import java.time.LocalDate;

/**
 * Widget «Apuntar gasto»: como la tarjeta de Gastos de Inicio, lo gastado este mes y el «+»; tocarlo abre el
 * formulario del gasto (nora://gasto). En 1×1, solo el «+». El importe lo deja Nora (publicarWidgets: gastos) y solo
 * se enseña mientras sea ese mes: al cambiar de mes, hasta que se abra Nora, solo dice «Apuntar gasto».
 */
public class WidgetGasto extends AppWidgetProvider {

    static void actualizarTodos(Context ctx) {
        AppWidgetManager m = AppWidgetManager.getInstance(ctx);
        int[] ids = m.getAppWidgetIds(new ComponentName(ctx, WidgetGasto.class));
        for (int id : ids) dibujar(ctx, m, id);
        if (ids.length > 0) WidgetDatos.programarMedianoche(ctx, WidgetGasto.class);
    }

    @Override
    public void onUpdate(Context ctx, AppWidgetManager m, int[] ids) { actualizarTodos(ctx); }

    @Override
    public void onAppWidgetOptionsChanged(Context ctx, AppWidgetManager m, int id, Bundle o) { dibujar(ctx, m, id); }

    @Override
    public void onReceive(Context ctx, Intent intent) {
        String a = intent.getAction();
        if (WidgetDatos.ACCION_ACTUALIZAR.equals(a) || Intent.ACTION_TIME_CHANGED.equals(a) || Intent.ACTION_TIMEZONE_CHANGED.equals(a)) actualizarTodos(ctx);
        else super.onReceive(ctx, intent);
    }

    static void dibujar(Context ctx, AppWidgetManager m, int widgetId) {
        JSONObject d = WidgetDatos.leer(ctx);
        WidgetDatos.Colores c = WidgetDatos.colores(ctx, d);
        RemoteViews v = new RemoteViews(ctx.getPackageName(), R.layout.widget_gasto);
        v.setInt(R.id.fondo, "setColorFilter", c.card);
        v.setInt(R.id.circulo, "setColorFilter", c.accent);
        v.setOnClickPendingIntent(R.id.fondo, WidgetDatos.abrir(ctx, "nora://gasto", 7));
        v.setOnClickPendingIntent(R.id.mas, WidgetDatos.abrir(ctx, "nora://gasto", 7));

        int wDp = m.getAppWidgetOptions(widgetId).getInt(AppWidgetManager.OPTION_APPWIDGET_MIN_WIDTH, 180);
        JSONObject g = d != null ? d.optJSONObject("gastos") : null;
        String mes = LocalDate.now().toString().substring(0, 7);
        boolean conImporte = g != null && mes.equals(g.optString("mes"));
        v.setViewVisibility(R.id.textos, wDp < 110 ? View.GONE : View.VISIBLE); // 1×1: solo el «+»
        // «Gastado en diciembre» no cabe en 2×1: ahí, solo el mes («Diciembre»)
        String nombre = conImporte ? g.optString("nombre") : "";
        String etiqueta = !conImporte || nombre.isEmpty() ? "Gastos"
            : wDp >= 190 ? "Gastado en " + nombre
            : Character.toUpperCase(nombre.charAt(0)) + nombre.substring(1);
        v.setTextViewText(R.id.etiqueta, etiqueta);
        v.setTextColor(R.id.etiqueta, c.muted);
        v.setTextViewText(R.id.importe, conImporte ? g.optString("gastado") : "Apuntar gasto");
        v.setTextColor(R.id.importe, conImporte ? c.red : c.text);
        m.updateAppWidget(widgetId, v);
    }
}
