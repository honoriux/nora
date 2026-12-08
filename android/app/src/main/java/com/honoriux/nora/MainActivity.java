package com.honoriux.nora;

import android.os.Bundle;
import androidx.activity.EdgeToEdge;
import com.getcapacitor.BridgeActivity;

public class MainActivity extends BridgeActivity {

    @Override
    protected void onCreate(Bundle savedInstanceState) {
        registerPlugin(NoraGooglePlugin.class); // permiso de Google Drive (antes de super.onCreate, que carga los plugins)
        registerPlugin(NoraPlayPlugin.class); // ¿hay versión nueva en Google Play?
        super.onCreate(savedInstanceState);
        EdgeToEdge.enable(this);
    }
}
