package com.honoriux.nora;

import android.appwidget.AppWidgetManager;
import android.appwidget.AppWidgetProvider;
import android.content.ComponentName;
import android.content.Context;
import android.content.Intent;
import android.graphics.Bitmap;
import android.graphics.Canvas;
import android.graphics.Color;
import android.graphics.DashPathEffect;
import android.graphics.Paint;
import android.graphics.Path;
import android.graphics.RectF;
import android.graphics.Typeface;
import android.os.Bundle;
import android.widget.RemoteViews;

import org.json.JSONArray;
import org.json.JSONObject;

import java.time.LocalDate;
import java.util.ArrayList;
import java.util.Comparator;
import java.util.List;

/**
 * Widget del mes: como Calendario → Mes de Nora (festivos, fines de semana, días pedidos según su estado, medio día,
 * punto en los días con tareas, franja del color del turno y hoy marcado). Se dibuja como una imagen del tamaño del
 * widget: con vistas sueltas, 42 casillas con colores y bordes no caben bien. Tocarlo abre el mes en Nora.
 * El color de cada día lo calcula Nora (infoDia) y lo deja en «dias»; fuera de ese tramo solo se marcan los fines de semana.
 */
public class WidgetMes extends AppWidgetProvider {

    // Los colores del calendario de Nora (styles.css: --c-nac, --c-ok…), iguales en claro y oscuro
    private static final int NAC = Color.parseColor("#e2555e"), OK = Color.parseColor("#3fae8c"), PEND = Color.parseColor("#f0c541"),
        PLAN = Color.parseColor("#5b8def"), OTRO = Color.parseColor("#a99ff0"), OSCURO = Color.parseColor("#23213a"),
        VENCIDA = Color.parseColor("#e0161d"); // rojo fuerte de las vencidas, como en el iPhone

    static void actualizarTodos(Context ctx) {
        AppWidgetManager m = AppWidgetManager.getInstance(ctx);
        int[] ids = m.getAppWidgetIds(new ComponentName(ctx, WidgetMes.class));
        for (int id : ids) dibujar(ctx, m, id);
        if (ids.length > 0) WidgetDatos.programarMedianoche(ctx, WidgetMes.class);
    }

    @Override
    public void onUpdate(Context ctx, AppWidgetManager m, int[] ids) { actualizarTodos(ctx); }

    @Override
    public void onAppWidgetOptionsChanged(Context ctx, AppWidgetManager m, int id, Bundle o) { dibujar(ctx, m, id); } // al cambiarle el tamaño

    @Override
    public void onReceive(Context ctx, Intent intent) {
        String a = intent.getAction();
        if (WidgetDatos.ACCION_ACTUALIZAR.equals(a) || Intent.ACTION_TIME_CHANGED.equals(a) || Intent.ACTION_TIMEZONE_CHANGED.equals(a)) actualizarTodos(ctx);
        else super.onReceive(ctx, intent);
    }

    static void dibujar(Context ctx, AppWidgetManager m, int widgetId) {
        JSONObject d = WidgetDatos.leer(ctx);
        WidgetDatos.Colores c = WidgetDatos.colores(ctx, d);
        // Tamaño del widget en vertical (ancho mínimo y alto máximo, en dp), a la densidad de la pantalla (con tope)
        Bundle o = m.getAppWidgetOptions(widgetId);
        int wDp = Math.max(150, o.getInt(AppWidgetManager.OPTION_APPWIDGET_MIN_WIDTH, 250));
        int hDp = Math.max(150, o.getInt(AppWidgetManager.OPTION_APPWIDGET_MAX_HEIGHT, 250));
        float dp = Math.min(ctx.getResources().getDisplayMetrics().density, 2.75f);
        Bitmap bmp = Bitmap.createBitmap(Math.round(wDp * dp), Math.round(hDp * dp), Bitmap.Config.ARGB_8888);
        pintar(new Canvas(bmp), bmp.getWidth(), bmp.getHeight(), dp, c, d);

        RemoteViews v = new RemoteViews(ctx.getPackageName(), R.layout.widget_mes);
        v.setImageViewBitmap(R.id.imagen, bmp);
        v.setContentDescription(R.id.imagen, "Calendario de " + WidgetDatos.MESES[LocalDate.now().getMonthValue() - 1].toLowerCase());
        v.setOnClickPendingIntent(R.id.imagen, WidgetDatos.abrir(ctx, "nora://calendario", 4));
        m.updateAppWidget(widgetId, v);
    }

    /**
     * Como el widget del iPhone, según el tamaño: pequeño, solo el mes; mediano (más ancho que alto), el mes a la
     * izquierda y a la derecha lo que toca; grande, el mes y debajo lo que toca.
     */
    private static void pintar(Canvas cv, int w, int h, float dp, WidgetDatos.Colores c, JSONObject d) {
        Paint p = new Paint(Paint.ANTI_ALIAS_FLAG);
        p.setColor(c.card);
        cv.drawRoundRect(new RectF(0, 0, w, h), 24 * dp, 24 * dp, p);
        LocalDate hoy = LocalDate.now();
        JSONObject info = d != null ? d.optJSONObject("dias") : null;
        float pad = 13 * dp, wDp = w / dp, hDp = h / dp;
        List<Proximo> prox = proximos(d, info, hoy, c);

        if (wDp < 250) { // pequeño
            float yt = titulo(cv, pad, pad, Math.min(15 * dp, w / 11f), hoy, c, false);
            rejilla(cv, new RectF(pad - 3 * dp, yt + 4 * dp, w - pad + 3 * dp, h - pad + 4 * dp), hoy, info, c, dp, true);
        } else if (hDp < wDp * .75f) { // mediano
            float lado = w * .53f;
            rejilla(cv, new RectF(pad - 3 * dp, pad - 4 * dp, pad - 3 * dp + lado, h - pad + 4 * dp), hoy, info, c, dp, true);
            float x = pad + lado + 6 * dp;
            float yt = titulo(cv, x, pad, Math.min(17 * dp, w / 18f), hoy, c, true);
            lista(cv, new RectF(x, yt + 8 * dp, w - pad, h - pad), prox, hoy, c, dp, 12.5f, false);
        } else { // grande
            float yt = titulo(cv, pad + 3 * dp, pad, Math.min(19 * dp, w / 15f), hoy, c, true);
            // Hasta 3 tareas (y «y N más» si hay más); el mes ocupa el resto
            float fila = 13.5f * dp * 1.65f;
            float altoLista = Math.min(3, Math.max(1, prox.size())) * fila + (prox.size() > 3 ? fila : 0) + 6 * dp;
            RectF area = new RectF(pad - 3 * dp, yt + 6 * dp, w - pad + 3 * dp, h - pad - altoLista);
            float abajo = rejilla(cv, area, hoy, info, c, dp, false);
            lista(cv, new RectF(pad + 3 * dp, abajo + 10 * dp, w - pad, h - pad + 6 * dp), prox, hoy, c, dp, 13.5f, true);
        }
    }

    /** «Diciembre 2026» (el año, en el color de la app); devuelve dónde acaba. */
    private static float titulo(Canvas cv, float x, float top, float tam, LocalDate hoy, WidgetDatos.Colores c, boolean conAño) {
        Paint t = new Paint(Paint.ANTI_ALIAS_FLAG);
        t.setTypeface(Typeface.create(Typeface.SERIF, Typeface.NORMAL));
        t.setTextSize(tam);
        String mes = WidgetDatos.MESES[hoy.getMonthValue() - 1];
        float y = top + tam * .82f;
        t.setColor(conAño ? c.text : c.accent);
        cv.drawText(mes, x, y, t);
        if (conAño) { t.setColor(c.accent); cv.drawText(" " + hoy.getYear(), x + t.measureText(mes), y, t); }
        return y + tam * .25f;
    }

    /** L M X J V S D y las semanas del mes (los días del anterior y del siguiente, apagados). Devuelve dónde acaba. */
    private static float rejilla(Canvas cv, RectF a, LocalDate hoy, JSONObject info, WidgetDatos.Colores c, float dp, boolean centrar) {
        LocalDate primero = hoy.withDayOfMonth(1);
        int huecos = primero.getDayOfWeek().getValue() - 1, semanas = (int) Math.ceil((huecos + primero.lengthOfMonth()) / 7.0);
        float gap = Math.max(2 * dp, Math.min(5 * dp, a.width() / 70f)), cabH = Math.min(14 * dp, a.height() / 9);
        float cw = (a.width() - 6 * gap) / 7f;
        // Casillas cuadradas o algo más altas si sobra alto (en el mediano); lo que sobre, repartido arriba y abajo
        float ch = Math.min(cw * 1.2f, (a.height() - cabH - (semanas - 1) * gap) / semanas);
        float x0 = a.left + (a.width() - (7 * cw + 6 * gap)) / 2f;
        float sobra = a.height() - cabH - semanas * ch - (semanas - 1) * gap;
        if (sobra > 0 && centrar) a = new RectF(a.left, a.top + sobra / 2, a.right, a.bottom);
        Paint letra = new Paint(Paint.ANTI_ALIAS_FLAG);
        letra.setTextAlign(Paint.Align.CENTER);
        letra.setTextSize(Math.min(10.5f * dp, cabH * .8f));
        letra.setColor(c.muted);
        String[] dias = { "L", "M", "X", "J", "V", "S", "D" };
        for (int i = 0; i < 7; i++) cv.drawText(dias[i], x0 + i * (cw + gap) + cw / 2, a.top + cabH * .75f, letra);
        float y = a.top + cabH;
        LocalDate dia = primero.minusDays(huecos);
        for (int s = 0; s < semanas; s++) {
            for (int i = 0; i < 7; i++) {
                celda(cv, new RectF(x0 + i * (cw + gap), y, x0 + i * (cw + gap) + cw, y + ch), dia, hoy, dia.getMonthValue() != hoy.getMonthValue(), info, c, dp);
                dia = dia.plusDays(1);
            }
            y += ch + gap;
        }
        return y - gap;
    }

    /** Una tarea de la lista: su día, su texto, el color del punto y si está vencida. */
    private static final class Proximo { LocalDate f; String t; int color; boolean venc; }

    /**
     * Como el iPhone: las vencidas (de cualquier mes) primero, en rojo fuerte, y luego las de lo que queda de este mes,
     * con el punto del color de su día (aprobado, pedido, festivo…; en los demás, el de Nora).
     */
    private static List<Proximo> proximos(JSONObject d, JSONObject info, LocalDate hoy, WidgetDatos.Colores c) {
        List<Proximo> out = new ArrayList<>();
        JSONArray ts = d != null ? d.optJSONArray("tareas") : null;
        if (ts == null) return out;
        LocalDate fin = hoy.withDayOfMonth(hoy.lengthOfMonth());
        for (int i = 0; i < ts.length(); i++) {
            JSONObject t = ts.optJSONObject(i);
            LocalDate f = t != null ? WidgetDatos.fecha(t.optString("f", null)) : null;
            if (f == null || f.isAfter(fin)) continue;
            Proximo x = new Proximo();
            String ic = t.optString("i", "");
            x.f = f; x.t = (ic.isEmpty() || "null".equals(ic) ? "" : ic + " ") + t.optString("t", ""); x.venc = f.isBefore(hoy);
            if (x.venc) x.color = VENCIDA;
            else {
                JSONArray k = info != null ? info.optJSONArray(f.toString()) : null;
                String cls = k != null ? k.optString(0, "").split(" ")[0] : "";
                x.color = "nac".equals(cls) ? NAC : "ok".equals(cls) ? OK : "pend".equals(cls) ? PEND : "plan".equals(cls) ? PLAN : "aotro".equals(cls) ? OTRO : c.accent;
            }
            out.add(x);
        }
        out.sort(Comparator.comparing(x -> x.f));
        return out;
    }

    /** La lista: punto, día (en gris; en rojo si está vencida) y el nombre; si no cabe todo, «y N más». */
    private static void lista(Canvas cv, RectF a, List<Proximo> l, LocalDate hoy, WidgetDatos.Colores c, float dp, float tamDp, boolean conMes) {
        Paint t = new Paint(Paint.ANTI_ALIAS_FLAG);
        t.setTextSize(tamDp * dp);
        float alto = tamDp * dp * 1.65f;
        if (l.isEmpty()) { t.setColor(c.muted); cv.drawText("Nada más este mes", a.left, a.top + tamDp * dp, t); return; }
        int caben = Math.max(1, (int) ((a.height() + alto * .4f) / alto)), n = l.size() > caben ? caben - 1 : l.size();
        if (n == 0) n = 1;
        float y = a.top + tamDp * dp;
        Paint pt = new Paint(Paint.ANTI_ALIAS_FLAG), dia = new Paint(Paint.ANTI_ALIAS_FLAG);
        dia.setTextSize(tamDp * dp);
        dia.setTypeface(Typeface.create(Typeface.DEFAULT, Typeface.BOLD));
        for (int i = 0; i < n; i++) {
            Proximo x = l.get(i);
            pt.setColor(x.color);
            cv.drawCircle(a.left + 3.5f * dp, y - tamDp * dp * .35f, 3.5f * dp, pt);
            boolean otroMes = conMes || x.f.getMonthValue() != hoy.getMonthValue() || x.f.getYear() != hoy.getYear();
            String fd = otroMes ? String.format("%02d/%02d", x.f.getDayOfMonth(), x.f.getMonthValue()) : String.format("%02d", x.f.getDayOfMonth());
            dia.setColor(x.venc ? VENCIDA : c.muted);
            float xd = a.left + 12 * dp;
            cv.drawText(fd, xd, y, dia);
            float xt = xd + (otroMes ? tamDp * dp * 3.1f : tamDp * dp * 1.6f);
            t.setColor(c.text);
            String s = x.t;
            float max = a.right - xt;
            if (t.measureText(s) > max) { while (s.length() > 1 && t.measureText(s + "…") > max) s = s.substring(0, s.length() - 1); s = s.trim() + "…"; }
            cv.drawText(s, xt, y, t);
            y += alto;
        }
        if (n < l.size()) { t.setColor(c.muted); t.setTextSize((tamDp - 1.5f) * dp); cv.drawText("y " + (l.size() - n) + " más", a.left + 12 * dp, y, t); }
    }

    private static void celda(Canvas cv, RectF r, LocalDate dia, LocalDate hoy, boolean otroMes, JSONObject info, WidgetDatos.Colores c, float dp) {
        JSONArray x = info != null ? info.optJSONArray(dia.toString()) : null;
        String cls = x != null ? x.optString(0, "") : (dia.getDayOfWeek().getValue() >= 6 ? "fin" : "");
        boolean tareas = x != null && x.optInt(1) == 1, medio = cls.contains("medio");
        String turno = x != null ? x.optString(2, "") : "";
        String base = cls.split(" ")[0];
        float rad = Math.min(10 * dp, r.width() / 4);
        int alpha = otroMes ? 90 : 255;

        Paint f = new Paint(Paint.ANTI_ALIAS_FLAG);
        int fondo, texto = c.text;
        switch (base) {
            case "fin": fondo = c.line; texto = c.muted; break;
            case "nac": fondo = NAC; texto = Color.WHITE; break;
            case "ok": fondo = OK; texto = Color.WHITE; break;
            case "pend": fondo = PEND; texto = OSCURO; break;
            case "aotro": fondo = OTRO; texto = OSCURO; break;
            case "plan": fondo = Color.argb(38, Color.red(PLAN), Color.green(PLAN), Color.blue(PLAN)); break;
            default: fondo = c.card;
        }
        if (medio) {
            // Medio día: la mitad de arriba a la izquierda con el color del estado y el resto como un día normal
            f.setColor(c.card); f.setAlpha(alpha);
            cv.drawRoundRect(r, rad, rad, f);
            cv.save();
            Path tri = new Path();
            tri.moveTo(r.left, r.top); tri.lineTo(r.right, r.top); tri.lineTo(r.left, r.bottom); tri.close();
            cv.clipPath(tri);
            f.setColor(fondo); f.setAlpha(alpha);
            cv.drawRoundRect(r, rad, rad, f);
            cv.restore();
            texto = c.text;
        } else {
            f.setColor(fondo); f.setAlpha(alpha);
            cv.drawRoundRect(r, rad, rad, f);
        }
        // Borde: los normales, de línea fina; los planificados, discontinuo en azul
        Paint b = new Paint(Paint.ANTI_ALIAS_FLAG);
        b.setStyle(Paint.Style.STROKE);
        if ("plan".equals(base)) {
            b.setColor(PLAN); b.setStrokeWidth(1.6f * dp); b.setPathEffect(new DashPathEffect(new float[] { 3 * dp, 2.5f * dp }, 0));
        } else if (base.isEmpty() || medio) {
            b.setColor(c.line); b.setStrokeWidth(1 * dp);
        } else b = null;
        if (b != null) {
            b.setAlpha(alpha);
            RectF ri = new RectF(r); ri.inset(b.getStrokeWidth() / 2, b.getStrokeWidth() / 2);
            cv.drawRoundRect(ri, rad, rad, b);
        }
        // Turno: franja abajo del color de su área
        if (!turno.isEmpty()) {
            try {
                Paint tu = new Paint(Paint.ANTI_ALIAS_FLAG);
                tu.setColor(Color.parseColor(turno)); tu.setAlpha(alpha);
                cv.save();
                Path clip = new Path(); clip.addRoundRect(r, rad, rad, Path.Direction.CW); cv.clipPath(clip);
                cv.drawRect(r.left, r.bottom - Math.max(3 * dp, r.height() / 9), r.right, r.bottom, tu);
                cv.restore();
            } catch (Exception ignorado) { }
        }
        // El número
        Paint n = new Paint(Paint.ANTI_ALIAS_FLAG);
        n.setTextAlign(Paint.Align.CENTER);
        n.setTextSize(Math.min(14 * dp, r.height() * .42f));
        n.setColor(texto); n.setAlpha(alpha);
        float yNum = r.centerY() - (n.descent() + n.ascent()) / 2 - (tareas ? r.height() * .06f : 0);
        cv.drawText(String.valueOf(dia.getDayOfMonth()), r.centerX(), yNum, n);
        // Punto de «con tareas» (blanco sobre festivos y aprobados)
        if (tareas && !otroMes) {
            Paint pt = new Paint(Paint.ANTI_ALIAS_FLAG);
            pt.setColor("nac".equals(base) || ("ok".equals(base) && !medio) ? Color.WHITE : c.accent);
            cv.drawCircle(r.centerX(), r.bottom - r.height() * .17f, Math.max(1.8f * dp, r.width() / 18), pt);
        }
        // Hoy: un círculo del color del texto alrededor
        if (dia.equals(hoy)) {
            Paint hp = new Paint(Paint.ANTI_ALIAS_FLAG);
            hp.setStyle(Paint.Style.STROKE); hp.setStrokeWidth(2 * dp); hp.setColor(texto == Color.WHITE ? Color.WHITE : c.text);
            cv.drawCircle(r.centerX(), r.centerY(), Math.min(r.width(), r.height()) / 2 - 3 * dp, hp);
        }
    }
}
