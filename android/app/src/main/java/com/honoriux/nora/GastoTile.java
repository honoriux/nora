package com.honoriux.nora;

import android.annotation.SuppressLint;
import android.app.PendingIntent;
import android.content.Intent;
import android.net.Uri;
import android.os.Build;
import android.service.quicksettings.TileService;

/**
 * «Apuntar gasto» en los ajustes rápidos (el panel que se baja desde arriba), lo más cómodo con el móvil bloqueado:
 * en Samsung la pantalla de bloqueo solo admite widgets de Samsung y Google. Si está bloqueado, pide desbloquear y
 * abre el formulario del gasto (nora://gasto).
 */
public class GastoTile extends TileService {

    @Override
    public void onClick() {
        if (isLocked()) unlockAndRun(this::abrir);
        else abrir();
    }

    @SuppressLint("StartActivityAndCollapseDeprecated")
    private void abrir() {
        Intent i = new Intent(Intent.ACTION_VIEW, Uri.parse("nora://gasto"), this, MainActivity.class)
            .addFlags(Intent.FLAG_ACTIVITY_NEW_TASK | Intent.FLAG_ACTIVITY_SINGLE_TOP);
        if (Build.VERSION.SDK_INT >= 34) {
            startActivityAndCollapse(PendingIntent.getActivity(this, 8, i, PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE));
        } else {
            startActivityAndCollapse(i);
        }
    }
}
