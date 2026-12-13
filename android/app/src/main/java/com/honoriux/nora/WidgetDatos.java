package com.honoriux.nora;

import android.app.AlarmManager;
import android.app.PendingIntent;
import android.content.ComponentName;
import android.content.Context;
import android.content.Intent;
import android.content.SharedPreferences;
import android.content.res.Configuration;
import android.graphics.Color;
import android.net.Uri;

import org.json.JSONArray;
import org.json.JSONObject;

import java.time.LocalDate;
import java.time.ZoneId;
import java.time.temporal.ChronoUnit;
import java.util.ArrayList;
import java.util.List;

/**
 * Lo común de los widgets: los datos que deja Nora (NoraWidgetPlugin), los colores según el tema, abrir Nora en su sitio
 * y redibujar a medianoche (lo que es «hoy» cambia aunque Nora no se abra).
 */
final class WidgetDatos {
    private static final String PREFS = "nora.widgets", CLAVE = "datos";
    static final String ACCION_ACTUALIZAR = "com.honoriux.nora.WIDGET_ACTUALIZAR";

    private WidgetDatos() { }

    static void guardar(Context ctx, String json) {
        ctx.getSharedPreferences(PREFS, Context.MODE_PRIVATE).edit().putString(CLAVE, json).apply();
    }

    /** Los datos guardados, o null si Nora aún no los ha dejado (recién instalada, sin abrir). */
    static JSONObject leer(Context ctx) {
        SharedPreferences p = ctx.getSharedPreferences(PREFS, Context.MODE_PRIVATE);
        String s = p.getString(CLAVE, null);
        if (s == null) return null;
        try { return new JSONObject(s); } catch (Exception e) { return null; }
    }

    /** Colores de la paleta de Nora (bg, card, text, muted, line, accent, red) en el tema que toca. */
    static final class Colores {
        int bg, card, text, muted, line, accent, red;
        boolean oscuro;
    }

    static Colores colores(Context ctx, JSONObject d) {
        String tema = d != null ? d.optString("tema", "auto") : "auto";
        boolean oscuro = "dark".equals(tema) || (!"light".equals(tema)
            && (ctx.getResources().getConfiguration().uiMode & Configuration.UI_MODE_NIGHT_MASK) == Configuration.UI_MODE_NIGHT_YES);
        JSONObject c = d != null && d.optJSONObject("col") != null ? d.optJSONObject("col").optJSONObject(oscuro ? "dark" : "light") : null;
        Colores k = new Colores();
        k.oscuro = oscuro;
        k.bg = color(c, "bg", oscuro ? "#15141f" : "#f2f1f7");
        k.card = color(c, "card", oscuro ? "#1f1d2c" : "#fbfaff");
        k.text = color(c, "text", oscuro ? "#ecebf3" : "#23213a");
        k.muted = color(c, "muted", oscuro ? "#8e8ba3" : "#8a879c");
        k.line = color(c, "line", oscuro ? "#2d2b3d" : "#e1dfec");
        k.accent = color(c, "accent", oscuro ? "#7c74e6" : "#6c63d9");
        k.red = color(c, "red", oscuro ? "#ef7d7d" : "#e0605f");
        return k;
    }

    private static int color(JSONObject c, String k, String porDefecto) {
        try { return Color.parseColor(c != null && !c.optString(k).isEmpty() ? c.optString(k) : porDefecto); }
        catch (Exception e) { return Color.parseColor(porDefecto); }
    }

    /** Abre Nora en un sitio (nora://tareas, nora://calendario, nora://nueva…); app.js lo recibe en abrirDesdeWidget. */
    static PendingIntent abrir(Context ctx, String url, int req) {
        Intent i = new Intent(Intent.ACTION_VIEW, Uri.parse(url), ctx, MainActivity.class);
        i.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK | Intent.FLAG_ACTIVITY_SINGLE_TOP);
        return PendingIntent.getActivity(ctx, req, i, PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE);
    }

    /** Plantilla para las filas de una lista: cada fila pone su dirección (nora://tarea/<id>). Tiene que ser mutable. */
    static PendingIntent plantilla(Context ctx, int req) {
        Intent i = new Intent(Intent.ACTION_VIEW, null, ctx, MainActivity.class);
        i.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK | Intent.FLAG_ACTIVITY_SINGLE_TOP);
        return PendingIntent.getActivity(ctx, req, i, PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_MUTABLE);
    }

    /**
     * Pide que se redibuje el widget al empezar el día siguiente. Sin despertar el móvil (RTC): si está dormido, se
     * redibuja en cuanto se encienda la pantalla, que es cuando se ve.
     */
    static void programarMedianoche(Context ctx, Class<?> widget) {
        AlarmManager am = (AlarmManager) ctx.getSystemService(Context.ALARM_SERVICE);
        if (am == null) return;
        Intent i = new Intent(ctx, widget).setAction(ACCION_ACTUALIZAR);
        i.setComponent(new ComponentName(ctx, widget));
        PendingIntent pi = PendingIntent.getBroadcast(ctx, widget.getSimpleName().hashCode(), i, PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE);
        long cuando = LocalDate.now().plusDays(1).atStartOfDay().plusSeconds(30).atZone(ZoneId.systemDefault()).toInstant().toEpochMilli();
        am.set(AlarmManager.RTC, cuando, pi);
    }

    static LocalDate fecha(String s) {
        try { return s == null || s.isEmpty() || "null".equals(s) ? null : LocalDate.parse(s); } catch (Exception e) { return null; }
    }

    /** Las próximas veces de una tarea que se repite («r», en días desde «desde»), de hoy en adelante. */
    static List<LocalDate> proximasVeces(JSONObject d, JSONObject t) {
        List<LocalDate> out = new ArrayList<>();
        JSONArray r = t.optJSONArray("r");
        LocalDate desde = fecha(d.optString("desde", null)), hoy = LocalDate.now();
        if (r == null || desde == null) return out;
        for (int i = 0; i < r.length(); i++) {
            LocalDate f = desde.plusDays(r.optInt(i));
            if (!f.isBefore(hoy)) out.add(f);
        }
        return out;
    }

    /** La fecha de una tarea; si pasa sola a la siguiente («s») y su día ya pasó, la próxima, aunque Nora no se haya abierto. */
    static LocalDate fechaDe(JSONObject d, JSONObject t) {
        LocalDate f = fecha(t.optString("f", null));
        if (f == null || t.optInt("s") != 1 || !f.isBefore(LocalDate.now())) return f;
        List<LocalDate> l = proximasVeces(d, t);
        return l.isEmpty() ? f : l.get(0);
    }

    static long dias(LocalDate f) { return ChronoUnit.DAYS.between(LocalDate.now(), f); }

    /** Como textoDias de app.js. */
    static String textoDias(long n) {
        if (n == 0) return "hoy";
        if (n == 1) return "mañana";
        if (n == -1) return "ayer";
        if (n < 0) return "hace " + (-n) + " días";
        if (n <= 60) return "en " + n + " días";
        if (n < 335) { long m = Math.round(n / 30.4); return "en " + m + (m == 1 ? " mes" : " meses"); }
        long a = Math.max(1, Math.round(n / 365.0));
        return "en " + a + (a == 1 ? " año" : " años");
    }

    static final String[] MESES = { "Enero", "Febrero", "Marzo", "Abril", "Mayo", "Junio", "Julio", "Agosto", "Septiembre", "Octubre", "Noviembre", "Diciembre" };

}
