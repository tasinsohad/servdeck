package app.servdeck.staff;

import android.os.Bundle;
import com.getcapacitor.BridgeActivity;
import com.getcapacitor.CapConfig;

public class MainActivity extends BridgeActivity {

    @Override
    public void onCreate(Bundle savedInstanceState) {
        registerPlugin(ServdeckRingerPlugin.class);
        ServdeckPrefs.useServer(this, CapConfig.loadDefault(this).getServerUrl());
        super.onCreate(savedInstanceState);
    }
}
