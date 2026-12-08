package com.honoriux.nora;

import android.appwidget.AppWidgetManager;
import android.appwidget.AppWidgetProvider;
import android.content.ComponentName;
import android.content.Context;
import android.content.Intent;
import android.net.Uri;
import android.text.SpannableStringBuilder;
import android.text.Spanned;
import android.text.style.ForegroundColorSpan;
import android.view.View;
import android.widget.RemoteViews;

import androidx.core.widget.RemoteViewsCompat;

import org.json.JSONArray;
import org.json.JSONObject;

import java.time.LocalDate;

/**
 * Widget de tareas: lo mismo que Inicio (vencidas, hoy, esta semana, lo que ya está dentro de su aviso y lo que no
 * tiene fecha), agrupado igual. Solo lectura: tocar una tarea la abre en Nora; el «+», una tarea nueva.
 * Qué sale lo decide cada día el widget con las reglas de Inicio, sobre las pendientes que deja Nora.
 */
public class WidgetTareas extends AppWidgetProvider {

    static void actualizarTodos(Context ctx) {
        AppWidgetManager m = AppWidgetManager.getInstance(ctx);
        int[] ids = m.getAppWidgetIds(new ComponentName(ctx, WidgetTareas.class));
        for (int id : ids) dibujar(ctx, m, id);
        if (ids.length > 0) WidgetDatos.programarMedianoche(ctx, WidgetTareas.class);
    }

    @Override
    public void onUpdate(Context ctx, AppWidgetManager m, int[] ids) { actualizarTodos(ctx); }

    @Override
    public void onReceive(Context ctx, Intent intent) {
        String a = intent.getAction();
        if (WidgetDatos.ACCION_ACTUALIZAR.equals(a) || Intent.ACTION_TIME_CHANGED.equals(a) || Intent.ACTION_TIMEZONE_CHANGED.equals(a)) actualizarTodos(ctx);
        else super.onReceive(ctx, intent);
    }

    private static final int VENCIDA = 0xFFE0161D; // rojo fuerte de las vencidas, como en el widget del iPhone
    private static final String[] GRUPOS = { "Vencidas", "Hoy", "Esta semana", "Se acerca", "Sin fecha" };

    static void dibujar(Context ctx, AppWidgetManager m, int widgetId) {
        JSONObject d = WidgetDatos.leer(ctx);
        WidgetDatos.Colores c = WidgetDatos.colores(ctx, d);
        RemoteViews v = new RemoteViews(ctx.getPackageName(), R.layout.widget_tareas);
        v.setInt(R.id.fondo, "setColorFilter", c.card);
        v.setTextColor(R.id.titulo, c.text);
        v.setInt(R.id.mas, "setColorFilter", c.accent);
        v.setTextColor(R.id.vacio, c.muted);
        v.setOnClickPendingIntent(R.id.cabecera, WidgetDatos.abrir(ctx, "nora://tareas", 1));
        v.setOnClickPendingIntent(R.id.vacio, WidgetDatos.abrir(ctx, "nora://tareas", 1));
        v.setOnClickPendingIntent(R.id.mas, WidgetDatos.abrir(ctx, "nora://nueva", 2));
        v.setPendingIntentTemplate(R.id.lista, WidgetDatos.plantilla(ctx, 3));

        LocalDate hoy = LocalDate.now(), finSemana = hoy.plusDays(7 - hoy.getDayOfWeek().getValue());
        RemoteViewsCompat.RemoteCollectionItems.Builder lista = new RemoteViewsCompat.RemoteCollectionItems.Builder().setHasStableIds(true).setViewTypeCount(2);
        int vencidas = 0, deHoy = 0, filas = 0;
        JSONArray tareas = d != null ? d.optJSONArray("tareas") : null;
        if (tareas != null) {
            // Primero se reparte cada tarea en su grupo, respetando el orden de Nora dentro de cada uno
            java.util.List<java.util.List<JSONObject>> grupos = new java.util.ArrayList<>();
            for (int g = 0; g < GRUPOS.length; g++) grupos.add(new java.util.ArrayList<>());
            for (int i = 0; i < tareas.length(); i++) {
                JSONObject t = tareas.optJSONObject(i);
                if (t == null) continue;
                LocalDate f = WidgetDatos.fecha(t.optString("f", null));
                boolean enAviso = f != null && !t.isNull("a") && WidgetDatos.dias(f) <= t.optInt("a");
                boolean sale = t.optInt("c") == 1 ? enAviso : f == null || !f.isAfter(finSemana) || enAviso;
                if (!sale) continue;
                int g = f == null ? 4 : f.isBefore(hoy) ? 0 : f.equals(hoy) ? 1 : !f.isAfter(finSemana) ? 2 : 3;
                grupos.get(g).add(t);
            }
            vencidas = grupos.get(0).size();
            deHoy = grupos.get(1).size();
            long fila = 0;
            for (int g = 0; g < GRUPOS.length; g++) {
                if (grupos.get(g).isEmpty()) continue;
                RemoteViews h = new RemoteViews(ctx.getPackageName(), R.layout.widget_tarea_grupo);
                h.setTextViewText(R.id.grupo, GRUPOS[g]);
                h.setTextColor(R.id.grupo, g == 0 ? VENCIDA : c.muted);
                lista.addItem(-(g + 1), h);
                for (JSONObject t : grupos.get(g)) {
                    RemoteViews r = new RemoteViews(ctx.getPackageName(), R.layout.widget_tarea_fila);
                    String icono = t.optString("i", "");
                    r.setTextViewText(R.id.texto, (icono.isEmpty() || "null".equals(icono) ? "" : icono + " ") + t.optString("t", ""));
                    r.setTextColor(R.id.texto, c.text);
                    LocalDate f = WidgetDatos.fecha(t.optString("f", null));
                    String hora = t.isNull("h") ? "" : t.optString("h", "");
                    String cuando = f == null ? "" : g == 1 && !hora.isEmpty() ? hora
                        : g >= 2 && WidgetDatos.dias(f) > 1 ? diaCorto(f) : WidgetDatos.textoDias(WidgetDatos.dias(f));
                    r.setTextViewText(R.id.cuando, cuando);
                    r.setViewVisibility(R.id.cuando, cuando.isEmpty() ? View.GONE : View.VISIBLE);
                    r.setTextColor(R.id.cuando, g == 0 ? VENCIDA : c.muted);
                    r.setInt(R.id.marca, "setColorFilter", g == 0 ? VENCIDA : g == 1 ? c.accent : c.muted);
                    r.setOnClickFillInIntent(R.id.fila, new Intent().setData(Uri.parse("nora://tarea/" + Uri.encode(t.optString("id")))));
                    lista.addItem(++fila, r);
                    filas++;
                }
            }
        }
        RemoteViewsCompat.setRemoteAdapter(ctx, v, widgetId, R.id.lista, lista.build());

        // Debajo del título: cuántas vencidas y de hoy, en rojo las vencidas
        SpannableStringBuilder sub = new SpannableStringBuilder();
        if (vencidas > 0) añadir(sub, vencidas + (vencidas == 1 ? " vencida" : " vencidas"), VENCIDA);
        if (deHoy > 0) { if (sub.length() > 0) añadir(sub, " · ", c.muted); añadir(sub, deHoy + " para hoy", c.muted); }
        if (sub.length() == 0 && filas > 0) añadir(sub, "Nada urgente", c.muted);
        v.setTextViewText(R.id.resumen, sub);
        v.setViewVisibility(R.id.resumen, sub.length() > 0 ? View.VISIBLE : View.GONE);
        v.setTextViewText(R.id.vacio, d == null ? "Abre Nora para ver aquí tus tareas." : "Nada pendiente.");
        v.setViewVisibility(R.id.vacio, filas == 0 ? View.VISIBLE : View.GONE);
        v.setViewVisibility(R.id.lista, filas == 0 ? View.GONE : View.VISIBLE);
        m.updateAppWidget(widgetId, v);
    }

    private static final String[] SEMANA = { "lun", "mar", "mié", "jue", "vie", "sáb", "dom" };

    /** «vie 11/12»: más claro que «en 3 días» para lo de esta semana y lo que se acerca. */
    private static String diaCorto(LocalDate f) {
        return SEMANA[f.getDayOfWeek().getValue() - 1] + " " + String.format("%02d/%02d", f.getDayOfMonth(), f.getMonthValue());
    }

    private static void añadir(SpannableStringBuilder sb, String s, int color) {
        int i = sb.length();
        sb.append(s);
        sb.setSpan(new ForegroundColorSpan(color), i, sb.length(), Spanned.SPAN_EXCLUSIVE_EXCLUSIVE);
    }
}
