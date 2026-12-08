package com.honoriux.nora;

import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;

/**
 * Nora (publicarWidgets en app.js) deja aquí lo que enseñan los widgets, ya calculado, cada vez que cambia algo.
 * Se guarda en el móvil y se redibujan los widgets que haya en la pantalla de inicio.
 */
@CapacitorPlugin(name = "NoraWidget")
public class NoraWidgetPlugin extends Plugin {

    @PluginMethod
    public void actualizar(PluginCall call) {
        String datos = call.getString("datos");
        if (datos == null) { call.reject("Faltan los datos"); return; }
        WidgetDatos.guardar(getContext(), datos);
        WidgetTareas.actualizarTodos(getContext());
        WidgetMes.actualizarTodos(getContext());
        WidgetGasto.actualizarTodos(getContext());
        call.resolve();
    }
}
