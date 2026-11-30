package app.servdeck.staff;

import android.os.Bundle;
import com.getcapacitor.BridgeActivity;
import com.getcapacitor.CapConfig;

public class MainActivity extends BridgeActivity {

    @Override
    public void onCreate(Bundle savedInstanceState) {
        registerPlugin(ServdeckRingerPlugin.class);
        CapConfig defaults = CapConfig.loadDefault(this);
        if (defaults.getServerUrl() == null) {
            String savedUrl = ServdeckRingerPlugin.getSavedServerUrl(this);
            if (savedUrl != null) {
                this.config = new CapConfig.Builder(this)
                    .setServerUrl(savedUrl)
                    .setErrorPath("offline.html")
                    .create();
            }
        }
        super.onCreate(savedInstanceState);
    }
}
