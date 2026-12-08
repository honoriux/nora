package com.honoriux.nora;

import androidx.activity.result.ActivityResultLauncher;
import androidx.activity.result.IntentSenderRequest;
import androidx.activity.result.contract.ActivityResultContracts;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;
import com.google.android.gms.auth.api.identity.AuthorizationRequest;
import com.google.android.gms.auth.api.identity.AuthorizationResult;
import com.google.android.gms.auth.api.identity.ClearTokenRequest;
import com.google.android.gms.auth.api.identity.Identity;
import com.google.android.gms.common.api.Scope;
import java.util.Collections;

/**
 * Permiso de Google para guardar los datos de Nora en la carpeta oculta de la app en el Google Drive del usuario
 * (ámbito drive.appdata: Nora solo ve sus propios ficheros, nunca el resto del Drive). Devuelve un token de acceso
 * de una hora; las llamadas a Drive las hace app.js. No se guarda nada aquí: el token se pide otra vez cuando hace
 * falta y, si el permiso ya se dio, Google lo da sin preguntar.
 */
@CapacitorPlugin(name = "NoraGoogle")
public class NoraGooglePlugin extends Plugin {

    private static final Scope DRIVE_APPDATA = new Scope("https://www.googleapis.com/auth/drive.appdata");
    private ActivityResultLauncher<IntentSenderRequest> lanzador;
    private PluginCall pendiente;

    @Override
    public void load() {
        lanzador = getActivity().registerForActivityResult(new ActivityResultContracts.StartIntentSenderForResult(), resultado -> {
            PluginCall call = pendiente;
            pendiente = null;
            if (call == null) return;
            try {
                AuthorizationResult r = Identity.getAuthorizationClient(getActivity()).getAuthorizationResultFromIntent(resultado.getData());
                responder(call, r);
            } catch (Exception e) {
                call.reject("No has dado permiso", "CANCELADO");
            }
        });
    }

    private void responder(PluginCall call, AuthorizationResult r) {
        if (r.getAccessToken() == null) { call.reject("Google no ha dado acceso", "SIN_TOKEN"); return; }
        JSObject o = new JSObject();
        o.put("token", r.getAccessToken());
        call.resolve(o);
    }

    /** { interactivo: true } puede enseñar la pantalla de permiso de Google; sin él, falla con PERMISO si hace falta. */
    @PluginMethod
    public void autorizar(PluginCall call) {
        boolean interactivo = Boolean.TRUE.equals(call.getBoolean("interactivo", false));
        AuthorizationRequest req = AuthorizationRequest.builder().setRequestedScopes(Collections.singletonList(DRIVE_APPDATA)).build();
        Identity.getAuthorizationClient(getActivity()).authorize(req)
            .addOnSuccessListener(r -> {
                if (!r.hasResolution()) { responder(call, r); return; }
                if (!interactivo || r.getPendingIntent() == null) { call.reject("Hace falta dar permiso otra vez", "PERMISO"); return; }
                pendiente = call;
                lanzador.launch(new IntentSenderRequest.Builder(r.getPendingIntent().getIntentSender()).build());
            })
            .addOnFailureListener(e -> call.reject(e.getMessage() != null ? e.getMessage() : "Error de Google", "ERROR"));
    }

    /** Olvida un token caducado o revocado, para que el siguiente autorizar() traiga uno nuevo. */
    @PluginMethod
    public void olvidarToken(PluginCall call) {
        String token = call.getString("token");
        if (token == null) { call.resolve(); return; }
        Identity.getAuthorizationClient(getActivity()).clearToken(ClearTokenRequest.builder().setToken(token).build())
            .addOnCompleteListener(t -> call.resolve());
    }
}
