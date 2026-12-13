package com.honoriux.nora;

import android.app.PendingIntent;
import android.appwidget.AppWidgetManager;
import android.appwidget.AppWidgetProvider;
import android.content.ComponentName;
import android.content.Context;
import android.content.Intent;
import android.content.SharedPreferences;
import android.graphics.Bitmap;
import android.graphics.Canvas;
import android.graphics.Color;
import android.graphics.DashPathEffect;
import android.graphics.Paint;
import android.graphics.Path;
import android.graphics.RectF;
import android.net.Uri;
import android.os.Bundle;
import android.text.SpannableStringBuilder;
import android.text.Spanned;
import android.text.style.ForegroundColorSpan;
import android.view.View;
import android.widget.RemoteViews;

import androidx.core.widget.RemoteViewsCompat;

import org.json.JSONArray;
import org.json.JSONObject;

import java.time.LocalDate;
import java.util.ArrayList;
import java.util.Comparator;
import java.util.List;

/**
 * Widget del mes: como Calendario → Mes de Nora (festivos, fines de semana, días pedidos según su estado, medio día,
 * punto en los días con tareas, franja del color del turno y hoy marcado) y, según el tamaño, como el del iPhone:
 * pequeño, solo el mes; mediano (más ancho que alto), el mes y a la derecha lo que toca; grande, el mes y debajo (más sitio para la lista cuantas más tareas haya, reparto()).
 * Las flechas ‹ › cambian de mes (de 12 atrás a 24 adelante, lo que deja Nora) y tocar el nombre vuelve al actual;
 * a medianoche vuelve solo. Tocar un día abre su hoja en Nora; tocar una tarea de la lista, la tarea sobre ese mes.
 * La rejilla se dibuja como imagen (42 casillas con colores y bordes no caben bien como vistas) y encima lleva una
 * casilla tocable por día, con el mismo reparto (widget_mes_rejilla.xml). El color de cada día lo calcula Nora
 * (infoDia) y lo deja en «dias»; fuera de ese tramo solo se marcan los fines de semana.
 */
public class WidgetMes extends AppWidgetProvider {

    // Los colores del calendario de Nora (styles.css: --c-nac, --c-ok…), iguales en claro y oscuro
    private static final int NAC = Color.parseColor("#e2555e"), OK = Color.parseColor("#3fae8c"), PEND = Color.parseColor("#f0c541"),
        PLAN = Color.parseColor("#5b8def"), OTRO = Color.parseColor("#a99ff0"), OSCURO = Color.parseColor("#23213a"),
        VENCIDA = Color.parseColor("#e0161d"); // rojo fuerte de las vencidas, como en el iPhone
    private static final int MIN = -12, MAX = 24; // hasta dónde llegan las flechas (publicarWidgets deja esos meses)
    private static final String ACCION_MES = "com.honoriux.nora.WIDGET_MES", PREFS = "nora.widgets";

    static void actualizarTodos(Context ctx) { actualizarTodos(ctx, false); }

    /** reiniciar: todos al mes actual (a medianoche). */
    static void actualizarTodos(Context ctx, boolean reiniciar) {
        AppWidgetManager m = AppWidgetManager.getInstance(ctx);
        int[] ids = m.getAppWidgetIds(new ComponentName(ctx, WidgetMes.class));
        for (int id : ids) {
            if (reiniciar) prefs(ctx).edit().remove("mes." + id).apply();
            dibujar(ctx, m, id);
        }
        if (ids.length > 0) WidgetDatos.programarMedianoche(ctx, WidgetMes.class);
    }

    private static SharedPreferences prefs(Context ctx) { return ctx.getSharedPreferences(PREFS, Context.MODE_PRIVATE); }

    @Override
    public void onUpdate(Context ctx, AppWidgetManager m, int[] ids) { actualizarTodos(ctx); }

    @Override
    public void onAppWidgetOptionsChanged(Context ctx, AppWidgetManager m, int id, Bundle o) { dibujar(ctx, m, id); } // al cambiarle el tamaño

    @Override
    public void onDeleted(Context ctx, int[] ids) {
        SharedPreferences.Editor e = prefs(ctx).edit();
        for (int id : ids) e.remove("mes." + id);
        e.apply();
    }

    @Override
    public void onReceive(Context ctx, Intent intent) {
        String a = intent.getAction();
        if (ACCION_MES.equals(a) && intent.getData() != null) {
            // nora-widget://mes/<id>/<cambio>: +1 o -1 (flechas) o 0 (volver al actual)
            List<String> p = intent.getData().getPathSegments();
            try {
                int id = Integer.parseInt(p.get(0)), cambio = Integer.parseInt(p.get(1));
                int mes = cambio == 0 ? 0 : Math.max(MIN, Math.min(MAX, prefs(ctx).getInt("mes." + id, 0) + cambio));
                prefs(ctx).edit().putInt("mes." + id, mes).apply();
                dibujar(ctx, AppWidgetManager.getInstance(ctx), id);
            } catch (Exception ignorado) { }
        } else if (WidgetDatos.ACCION_ACTUALIZAR.equals(a)) actualizarTodos(ctx, true);
        else if (Intent.ACTION_TIME_CHANGED.equals(a) || Intent.ACTION_TIMEZONE_CHANGED.equals(a)) actualizarTodos(ctx);
        else super.onReceive(ctx, intent);
    }

    private static PendingIntent cambiarMes(Context ctx, int id, int cambio) {
        Intent i = new Intent(ctx, WidgetMes.class).setAction(ACCION_MES).setData(Uri.parse("nora-widget://mes/" + id + "/" + cambio));
        return PendingIntent.getBroadcast(ctx, 0, i, PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE);
    }

    static void dibujar(Context ctx, AppWidgetManager m, int widgetId) {
        JSONObject d = WidgetDatos.leer(ctx);
        WidgetDatos.Colores c = WidgetDatos.colores(ctx, d);
        JSONObject info = d != null ? d.optJSONObject("dias") : null;
        LocalDate hoy = LocalDate.now();
        int desplazado = prefs(ctx).getInt("mes." + widgetId, 0);
        LocalDate mes = hoy.withDayOfMonth(1).plusMonths(desplazado);

        // Tamaño del widget en vertical (ancho mínimo y alto máximo, en dp) y el diseño que toca
        Bundle o = m.getAppWidgetOptions(widgetId);
        int wDp = Math.max(110, o.getInt(AppWidgetManager.OPTION_APPWIDGET_MIN_WIDTH, 250));
        int hDp = Math.max(110, o.getInt(AppWidgetManager.OPTION_APPWIDGET_MAX_HEIGHT, 170));
        boolean peq = wDp < 250, med = !peq && hDp < wDp * .75f;
        List<Proximo> l = peq ? null : proximos(d, info, hoy, mes, c);
        LocalDate primero = mes.minusDays(mes.getDayOfWeek().getValue() - 1);
        int semanas = (int) Math.ceil((mes.getDayOfWeek().getValue() - 1 + mes.lengthOfMonth()) / 7.0);
        int rep = peq || med ? 0 : reparto(hDp - 54, l.size(), semanas, ctx.getResources().getConfiguration().fontScale);
        RemoteViews v = new RemoteViews(ctx.getPackageName(), peq ? R.layout.widget_mes_p : med ? R.layout.widget_mes_m : GRANDES[rep]);
        v.setInt(R.id.fondo, "setColorFilter", c.card);

        // Cabecera: «Diciembre 2026» (en el pequeño, solo el mes, en el color de la app; si no cabe, la letra se encoge) y las flechas
        SpannableStringBuilder t = new SpannableStringBuilder();
        String nombre = WidgetDatos.MESES[mes.getMonthValue() - 1];
        añadir(t, nombre, peq ? c.accent : c.text);
        if (!peq) añadir(t, " " + mes.getYear(), c.accent);
        v.setTextViewText(R.id.titulo, t);
        v.setOnClickPendingIntent(R.id.titulo, desplazado == 0 ? WidgetDatos.abrir(ctx, "nora://calendario", 4) : cambiarMes(ctx, widgetId, 0));
        v.setInt(R.id.ant, "setColorFilter", c.accent);
        v.setInt(R.id.sig, "setColorFilter", c.accent);
        v.setInt(R.id.ant, "setImageAlpha", desplazado > MIN ? 255 : 70);
        v.setInt(R.id.sig, "setImageAlpha", desplazado < MAX ? 255 : 70);
        v.setOnClickPendingIntent(R.id.ant, cambiarMes(ctx, widgetId, -1));
        v.setOnClickPendingIntent(R.id.sig, cambiarMes(ctx, widgetId, 1));

        // La rejilla, del tamaño aproximado que tendrá (se ajusta con fitXY), y una casilla tocable por día
        float gw = peq ? wDp - 20 : med ? (wDp - 30) * .53f : wDp - 24;
        float gh = peq ? hDp - 50 : med ? hDp - 20 : (hDp - 54) * REPARTO[rep];
        float dp = Math.min(ctx.getResources().getDisplayMetrics().density, 2.75f);
        Bitmap bmp = Bitmap.createBitmap(Math.max(50, Math.round(gw * dp)), Math.max(50, Math.round(gh * dp)), Bitmap.Config.ARGB_8888);
        rejilla(new Canvas(bmp), bmp.getWidth(), bmp.getHeight(), dp, mes, primero, semanas, hoy, info, c);
        v.setImageViewBitmap(R.id.rejilla, bmp);
        int[] filas = { R.id.f0, R.id.f1, R.id.f2, R.id.f3, R.id.f4, R.id.f5 };
        for (int s = 0; s < 6; s++) v.setViewVisibility(filas[s], s < semanas ? View.VISIBLE : View.GONE);
        for (int i = 0; i < semanas * 7; i++) {
            LocalDate dia = primero.plusDays(i);
            int idCasilla = ctx.getResources().getIdentifier("c" + i, "id", ctx.getPackageName());
            v.setOnClickPendingIntent(idCasilla, WidgetDatos.abrir(ctx, "nora://dia/" + dia, 6));
            v.setContentDescription(idCasilla, dia.getDayOfMonth() + " de " + WidgetDatos.MESES[dia.getMonthValue() - 1].toLowerCase());
        }

        // Lo que toca: en el mes actual, las vencidas primero y lo que queda del mes; en otro, las de ese mes
        if (!peq) {
            RemoteViewsCompat.RemoteCollectionItems.Builder items = new RemoteViewsCompat.RemoteCollectionItems.Builder().setHasStableIds(true).setViewTypeCount(1);
            long n = 0;
            for (Proximo x : l) {
                RemoteViews r = new RemoteViews(ctx.getPackageName(), R.layout.widget_mes_fila);
                r.setInt(R.id.punto, "setColorFilter", x.color);
                boolean otroMes = !x.f.withDayOfMonth(1).equals(mes);
                r.setTextViewText(R.id.dia, otroMes ? String.format("%02d/%02d", x.f.getDayOfMonth(), x.f.getMonthValue()) : String.format("%02d", x.f.getDayOfMonth()));
                r.setTextColor(R.id.dia, x.venc ? VENCIDA : c.muted);
                r.setTextViewText(R.id.texto, x.t);
                r.setTextColor(R.id.texto, c.text);
                r.setOnClickFillInIntent(R.id.fila, new Intent().setData(Uri.parse("nora://dia/" + x.f + "/" + Uri.encode(x.id))));
                items.addItem(++n, r);
            }
            v.setPendingIntentTemplate(R.id.lista, WidgetDatos.plantilla(ctx, 5));
            RemoteViewsCompat.setRemoteAdapter(ctx, v, widgetId, R.id.lista, items.build());
            v.setTextViewText(R.id.vacio, desplazado == 0 ? "Nada más este mes." : "Nada este mes.");
            v.setTextColor(R.id.vacio, c.muted);
            v.setViewVisibility(R.id.vacio, l.isEmpty() ? View.VISIBLE : View.GONE);
            v.setViewVisibility(R.id.lista, l.isEmpty() ? View.GONE : View.VISIBLE);
        }
        m.updateAppWidget(widgetId, v);
    }

    // El grande, según las tareas que haya: la parte del alto que se lleva el mes (el resto, la lista) y su diseño
    private static final float[] REPARTO = { .75f, .65f, .55f, .45f };
    private static final int[] GRANDES = { R.layout.widget_mes_g, R.layout.widget_mes_g2, R.layout.widget_mes_g3, R.layout.widget_mes_g4 };

    /**
     * El mes se queda con todo lo que puede (hasta 3/4) mientras quepan las tareas; si no caben, va cediendo sitio a la
     * lista sin que cada semana baje de 26 dp, para que los días se sigan leyendo y tocando. Lo que no quepa, deslizando.
     */
    private static int reparto(float alto, int tareas, int semanas, float letra) {
        float lista = tareas * 26 * Math.max(1, letra);
        int i = 0;
        while (i < REPARTO.length - 1 && alto * (1 - REPARTO[i]) < lista && alto * REPARTO[i + 1] / (semanas + .5f) >= 26) i++;
        return i;
    }

    private static void añadir(SpannableStringBuilder sb, String s, int color) {
        int i = sb.length();
        sb.append(s);
        sb.setSpan(new ForegroundColorSpan(color), i, sb.length(), Spanned.SPAN_EXCLUSIVE_EXCLUSIVE);
    }

    /**
     * L M X J V S D y las semanas del mes. Reparto fijo, el mismo de las casillas tocables: la fila de las letras vale 1
     * y cada semana 2; las 7 columnas, iguales.
     */
    private static void rejilla(Canvas cv, int w, int h, float dp, LocalDate mes, LocalDate primero, int semanas, LocalDate hoy, JSONObject info, WidgetDatos.Colores c) {
        float unidad = h / (1f + 2 * semanas), colW = w / 7f, gap = Math.max(2 * dp, Math.min(4 * dp, colW / 9));
        Paint letra = new Paint(Paint.ANTI_ALIAS_FLAG);
        letra.setTextAlign(Paint.Align.CENTER);
        letra.setTextSize(Math.min(10.5f * dp, unidad * .75f));
        letra.setColor(c.muted);
        String[] dias = { "L", "M", "X", "J", "V", "S", "D" };
        for (int i = 0; i < 7; i++) cv.drawText(dias[i], i * colW + colW / 2, unidad * .72f, letra);
        LocalDate dia = primero;
        for (int s = 0; s < semanas; s++) {
            float top = unidad * (1 + 2 * s);
            for (int i = 0; i < 7; i++) {
                RectF r = new RectF(i * colW + gap / 2, top + gap / 2, (i + 1) * colW - gap / 2, top + 2 * unidad - gap / 2);
                celda(cv, r, dia, hoy, !dia.withDayOfMonth(1).equals(mes), info, c, dp);
                dia = dia.plusDays(1);
            }
        }
    }

    /** Una tarea de la lista: su día, su texto, el color del punto y si está vencida. */
    private static final class Proximo { LocalDate f; String t, id; int color; boolean venc; }

    /**
     * Como el iPhone: en el mes actual, las vencidas (de cualquier mes) primero, en rojo fuerte, y luego lo que queda
     * de él; en otro mes, las de ese mes. El punto, del color de su día (aprobado, pedido, festivo…; en los demás, el de Nora).
     */
    private static List<Proximo> proximos(JSONObject d, JSONObject info, LocalDate hoy, LocalDate mes, WidgetDatos.Colores c) {
        List<Proximo> out = new ArrayList<>();
        JSONArray ts = d != null ? d.optJSONArray("tareas") : null;
        if (ts == null) return out;
        boolean actual = mes.equals(hoy.withDayOfMonth(1));
        for (int i = 0; i < ts.length(); i++) {
            JSONObject t = ts.optJSONObject(i);
            LocalDate suya = t != null ? WidgetDatos.fechaDe(d, t) : null;
            if (suya == null) continue;
            // La tarea y, si se repite, sus próximas veces (salvo las de cada pocos días, «d», que llenarían la lista)
            List<LocalDate> fechas = new ArrayList<>();
            fechas.add(suya);
            if (t.optInt("d") != 1) for (LocalDate otra : WidgetDatos.proximasVeces(d, t)) if (otra.isAfter(suya)) fechas.add(otra);
            for (LocalDate f : fechas) {
                boolean venc = f.isBefore(hoy), deEste = f.withDayOfMonth(1).equals(mes);
                if (actual ? !(venc || deEste) : !deEste) continue;
                Proximo x = new Proximo();
                String ic = t.optString("i", "");
                x.f = f; x.id = t.optString("id"); x.venc = venc;
                x.t = (ic.isEmpty() || "null".equals(ic) ? "" : ic + " ") + t.optString("t", "");
                if (venc) x.color = VENCIDA;
                else {
                    JSONArray k = info != null ? info.optJSONArray(f.toString()) : null;
                    String cls = k != null ? k.optString(0, "").split(" ")[0] : "";
                    x.color = "nac".equals(cls) ? NAC : "ok".equals(cls) ? OK : "pend".equals(cls) ? PEND : "plan".equals(cls) ? PLAN : "aotro".equals(cls) ? OTRO : c.accent;
                }
                out.add(x);
            }
        }
        out.sort(Comparator.comparing(x -> x.f));
        return out;
    }

    private static void celda(Canvas cv, RectF r, LocalDate dia, LocalDate hoy, boolean otroMes, JSONObject info, WidgetDatos.Colores c, float dp) {
        JSONArray x = info != null ? info.optJSONArray(dia.toString()) : null;
        String cls = x != null ? x.optString(0, "") : (dia.getDayOfWeek().getValue() >= 6 ? "fin" : "");
        boolean tareas = x != null && x.optInt(1) == 1, medio = cls.contains("medio");
        String turno = x != null ? x.optString(2, "") : "";
        String base = cls.split(" ")[0];
        float rad = Math.min(9 * dp, Math.min(r.width(), r.height()) / 4);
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
        n.setTextSize(Math.min(14 * dp, Math.min(r.height(), r.width()) * .5f));
        n.setColor(texto); n.setAlpha(alpha);
        float yNum = r.centerY() - (n.descent() + n.ascent()) / 2 - (tareas ? r.height() * .06f : 0);
        cv.drawText(String.valueOf(dia.getDayOfMonth()), r.centerX(), yNum, n);
        // Punto de «con tareas» (blanco sobre festivos y aprobados)
        if (tareas && !otroMes) {
            Paint pt = new Paint(Paint.ANTI_ALIAS_FLAG);
            pt.setColor("nac".equals(base) || ("ok".equals(base) && !medio) ? Color.WHITE : c.accent);
            cv.drawCircle(r.centerX(), r.bottom - r.height() * .17f, Math.max(1.8f * dp, Math.min(r.width(), r.height()) / 18), pt);
        }
        // Hoy: un círculo del color del texto alrededor
        if (dia.equals(hoy)) {
            Paint hp = new Paint(Paint.ANTI_ALIAS_FLAG);
            hp.setStyle(Paint.Style.STROKE); hp.setStrokeWidth(2 * dp); hp.setColor(texto == Color.WHITE ? Color.WHITE : c.text);
            cv.drawCircle(r.centerX(), r.centerY(), Math.min(r.width(), r.height()) / 2 - 2.5f * dp, hp);
        }
    }
}
