package app.bhagirathi.notes;

import android.Manifest;
import android.content.Intent;
import android.net.Uri;
import android.os.Build;
import android.provider.Settings;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;
import com.getcapacitor.annotation.Permission;
import com.getcapacitor.annotation.PermissionCallback;
import org.json.JSONArray;

@CapacitorPlugin(name = "DeviceReminders", permissions = {
    @Permission(alias = "notifications", strings = {Manifest.permission.POST_NOTIFICATIONS})
})
public class ReminderPlugin extends Plugin {
    @Override public void load() {
        handleOnNewIntent(getActivity().getIntent());
    }

    @Override protected void handleOnNewIntent(Intent intent) {
        if (intent != null && "app.bhagirathi.notes.REMINDERS".equals(intent.getAction())) {
            intent.setAction(null);
            notifyListeners("openReminders", new JSObject(), true);
        }
    }

    @Override protected void handleOnResume() {
        notifyListeners("resume", new JSObject());
    }

    @PluginMethod public void requestAlerts(PluginCall call) {
        if (Build.VERSION.SDK_INT >= 33 && !ReminderReceiver.enabled(getContext())) {
            requestPermissionForAlias("notifications", call, "result");
        } else result(call);
    }

    @PermissionCallback private void result(PluginCall call) {
        JSObject status = new JSObject();
        status.put("enabled", ReminderReceiver.enabled(getContext()));
        status.put("exact", ReminderReceiver.exact(getContext()));
        call.resolve(status);
    }

    @PluginMethod public void settings(PluginCall call) {
        Uri app = Uri.parse("package:" + getContext().getPackageName());
        Intent intent = new Intent(Settings.ACTION_APPLICATION_DETAILS_SETTINGS, app);
        if (call.getBoolean("exact", false) && Build.VERSION.SDK_INT >= 31) {
            intent = new Intent(Settings.ACTION_REQUEST_SCHEDULE_EXACT_ALARM, app);
        } else if (Build.VERSION.SDK_INT >= 26) {
            intent = new Intent(Settings.ACTION_APP_NOTIFICATION_SETTINGS)
                .putExtra(Settings.EXTRA_APP_PACKAGE, getContext().getPackageName());
        }
        try {
            getActivity().startActivity(intent);
            call.resolve();
        } catch (Exception unavailable) {
            call.reject("Open Bhagirathi in Android settings.");
        }
    }

    @PluginMethod public void sync(PluginCall call) {
        try {
            JSONArray items = call.getArray("items");
            if (items == null) throw new IllegalArgumentException();
            ReminderReceiver.sync(getContext(), items);
            result(call);
        } catch (Exception error) {
            call.reject("Could not schedule device reminders.", error);
        }
    }
}
