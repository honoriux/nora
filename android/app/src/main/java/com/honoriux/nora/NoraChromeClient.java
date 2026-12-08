package com.honoriux.nora;

import android.app.AlertDialog;
import android.webkit.JsPromptResult;
import android.webkit.JsResult;
import android.webkit.WebView;
import android.widget.EditText;

import com.getcapacitor.Bridge;
import com.getcapacitor.BridgeWebChromeClient;

/**
 * El de Capacitor, pero con los diálogos de alert, confirm y prompt en español («Aceptar» y «Cancelar»; Capacitor
 * los trae fijos en inglés) y el prompt con su texto ya escrito (Capacitor lo dejaba vacío). Lo demás (selector de
 * archivos, permisos…) sigue igual.
 */
public class NoraChromeClient extends BridgeWebChromeClient {

    private final Bridge bridge;

    public NoraChromeClient(Bridge bridge) {
        super(bridge);
        this.bridge = bridge;
    }

    private boolean cerrando() { return bridge.getActivity().isFinishing(); }

    @Override
    public boolean onJsAlert(WebView view, String url, String message, final JsResult result) {
        if (cerrando()) return true;
        new AlertDialog.Builder(view.getContext())
            .setMessage(message)
            .setPositiveButton("Aceptar", (d, i) -> result.confirm())
            .setOnCancelListener(d -> result.cancel())
            .show();
        return true;
    }

    @Override
    public boolean onJsConfirm(WebView view, String url, String message, final JsResult result) {
        if (cerrando()) return true;
        new AlertDialog.Builder(view.getContext())
            .setMessage(message)
            .setPositiveButton("Aceptar", (d, i) -> result.confirm())
            .setNegativeButton("Cancelar", (d, i) -> result.cancel())
            .setOnCancelListener(d -> result.cancel())
            .show();
        return true;
    }

    @Override
    public boolean onJsPrompt(WebView view, String url, String message, String defaultValue, final JsPromptResult result) {
        if (cerrando()) return true;
        final EditText campo = new EditText(view.getContext());
        if (defaultValue != null) campo.setText(defaultValue);
        new AlertDialog.Builder(view.getContext())
            .setMessage(message)
            .setView(campo)
            .setPositiveButton("Aceptar", (d, i) -> result.confirm(campo.getText().toString().trim()))
            .setNegativeButton("Cancelar", (d, i) -> result.cancel())
            .setOnCancelListener(d -> result.cancel())
            .show();
        return true;
    }
}
