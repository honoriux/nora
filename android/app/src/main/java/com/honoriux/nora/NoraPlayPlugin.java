package com.honoriux.nora;

import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;
import com.google.android.play.core.appupdate.AppUpdateManagerFactory;
import com.google.android.play.core.install.model.UpdateAvailability;

/**
 * Pregunta a Google Play si hay una versión más nueva de Nora (Configuración → Acerca de). Solo funciona con la app
 * instalada desde Play; en las de prueba falla y Nora no dice nada.
 */
@CapacitorPlugin(name = "NoraPlay")
public class NoraPlayPlugin extends Plugin {

    @PluginMethod
    public void hayActualizacion(PluginCall call) {
        AppUpdateManagerFactory.create(getContext()).getAppUpdateInfo()
            .addOnSuccessListener(info -> {
                JSObject o = new JSObject();
                o.put("hay", info.updateAvailability() == UpdateAvailability.UPDATE_AVAILABLE);
                call.resolve(o);
            })
            .addOnFailureListener(e -> call.reject("No se puede consultar Google Play", "SIN_PLAY"));
    }
}
