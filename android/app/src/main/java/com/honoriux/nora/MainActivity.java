package com.honoriux.nora;

import android.os.Bundle;
import androidx.activity.EdgeToEdge;
import com.getcapacitor.BridgeActivity;

public class MainActivity extends BridgeActivity {

    @Override
    protected void onCreate(Bundle savedInstanceState) {
        registerPlugin(NoraGooglePlugin.class); // permiso de Google Drive (antes de super.onCreate, que carga los plugins)
        registerPlugin(NoraPlayPlugin.class); // ¿hay versión nueva en Google Play?
        registerPlugin(NoraWidgetPlugin.class); // lo que enseñan los widgets
        super.onCreate(savedInstanceState);
        EdgeToEdge.enable(this);
        bridge.getWebView().setWebChromeClient(new NoraChromeClient(bridge)); // confirmaciones en español
    }
}
