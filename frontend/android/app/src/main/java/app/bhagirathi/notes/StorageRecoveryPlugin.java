package app.bhagirathi.notes;

import android.app.Activity;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;

@CapacitorPlugin(name = "StorageRecovery")
public final class StorageRecoveryPlugin extends Plugin {
    @PluginMethod
    public void retry(PluginCall call) {
        // A failed SQLite plugin stays unavailable for the life of its bridge.
        // Recreate the activity and all plugins without touching any stored data.
        Activity activity = getActivity();
        call.resolve();
        activity.runOnUiThread(activity::recreate);
    }
}
