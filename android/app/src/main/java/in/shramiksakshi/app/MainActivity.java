package in.shramiksakshi.app;

import android.Manifest;
import android.annotation.SuppressLint;
import android.content.Context;
import android.content.pm.PackageManager;
import android.graphics.Color;
import android.location.Location;
import android.location.LocationManager;
import android.os.Build;
import android.os.Bundle;
import android.provider.Settings;
import android.view.View;
import android.webkit.JavascriptInterface;
import android.webkit.WebView;
import androidx.activity.OnBackPressedCallback;
import androidx.core.app.ActivityCompat;
import androidx.core.content.ContextCompat;
import androidx.core.graphics.Insets;
import androidx.core.view.ViewCompat;
import androidx.core.view.WindowCompat;
import androidx.core.view.WindowInsetsCompat;
import androidx.core.view.WindowInsetsControllerCompat;
import com.getcapacitor.BridgeActivity;

public class MainActivity extends BridgeActivity {
    private static final int LOCATION_PERMISSION_REQUEST_CODE = 6301;

    @Override
    protected void onCreate(Bundle savedInstanceState) {
        super.onCreate(savedInstanceState);

        configureModernSystemBars();
        requestRuntimeFieldPermissions();

        if (getBridge() != null && getBridge().getWebView() != null) {
            WebView webView = getBridge().getWebView();
            webView.addJavascriptInterface(new ShramikNativeBridge(this), "ShramikNative");
        }

        getOnBackPressedDispatcher().addCallback(this, new OnBackPressedCallback(true) {
            @Override
            public void handleOnBackPressed() {
                if (getBridge() != null && getBridge().getWebView() != null && getBridge().getWebView().canGoBack()) {
                    getBridge().getWebView().goBack();
                } else {
                    setEnabled(false);
                    getOnBackPressedDispatcher().onBackPressed();
                }
            }
        });
    }

    private void configureModernSystemBars() {
        View rootView = findViewById(android.R.id.content);
        if (rootView == null) return;

        // Ensure Android 15/16 (API 35/36) edge-to-edge system bars & camera cutouts never overlap WebView content
        getWindow().setStatusBarColor(Color.parseColor("#1B4332"));
        getWindow().setNavigationBarColor(Color.parseColor("#19231F"));

        WindowInsetsControllerCompat controller = WindowCompat.getInsetsController(getWindow(), rootView);
        if (controller != null) {
            controller.setAppearanceLightStatusBars(false);
            controller.setAppearanceLightNavigationBars(false);
        }

        ViewCompat.setOnApplyWindowInsetsListener(rootView, (view, windowInsets) -> {
            Insets systemBars = windowInsets.getInsets(
                WindowInsetsCompat.Type.systemBars() | WindowInsetsCompat.Type.displayCutout()
            );
            view.setPadding(systemBars.left, systemBars.top, systemBars.right, systemBars.bottom);
            return WindowInsetsCompat.CONSUMED;
        });
    }

    private void requestRuntimeFieldPermissions() {
        String[] needed = new String[] {
            Manifest.permission.ACCESS_FINE_LOCATION,
            Manifest.permission.ACCESS_COARSE_LOCATION
        };
        boolean missing = false;
        for (String perm : needed) {
            if (ContextCompat.checkSelfPermission(this, perm) != PackageManager.PERMISSION_GRANTED) {
                missing = true;
                break;
            }
        }
        if (missing) {
            ActivityCompat.requestPermissions(this, needed, LOCATION_PERMISSION_REQUEST_CODE);
        }
    }

    public static class ShramikNativeBridge {
        private final Context context;

        ShramikNativeBridge(Context context) {
            this.context = context.getApplicationContext();
        }

        @JavascriptInterface
        public boolean isNativeBridgeReady() {
            return true;
        }

        @JavascriptInterface
        public String getAppVersion() {
            return "1.1.0";
        }

        @JavascriptInterface
        public String getPlatformInfo() {
            return "android-api-" + Build.VERSION.SDK_INT + "-" + Build.MANUFACTURER + "-" + Build.MODEL;
        }

        @JavascriptInterface
        public String getLocationPermissionLevel() {
            boolean hasFine = ContextCompat.checkSelfPermission(
                context,
                Manifest.permission.ACCESS_FINE_LOCATION
            ) == PackageManager.PERMISSION_GRANTED;
            if (hasFine) {
                return "precise";
            }
            boolean hasCoarse = ContextCompat.checkSelfPermission(
                context,
                Manifest.permission.ACCESS_COARSE_LOCATION
            ) == PackageManager.PERMISSION_GRANTED;
            return hasCoarse ? "coarse" : "denied";
        }

        @SuppressLint("MissingPermission")
        @JavascriptInterface
        public boolean isMockLocationEnabled() {
            try {
                if (Build.VERSION.SDK_INT < Build.VERSION_CODES.M) {
                    String mockSetting = Settings.Secure.getString(
                        context.getContentResolver(),
                        Settings.Secure.ALLOW_MOCK_LOCATION
                    );
                    if (!"0".equals(mockSetting)) {
                        return true;
                    }
                }

                boolean hasFine = ContextCompat.checkSelfPermission(
                    context,
                    Manifest.permission.ACCESS_FINE_LOCATION
                ) == PackageManager.PERMISSION_GRANTED;
                boolean hasCoarse = ContextCompat.checkSelfPermission(
                    context,
                    Manifest.permission.ACCESS_COARSE_LOCATION
                ) == PackageManager.PERMISSION_GRANTED;

                if (!hasFine && !hasCoarse) {
                    return false;
                }

                LocationManager lm = (LocationManager) context.getSystemService(Context.LOCATION_SERVICE);
                if (lm == null) return false;

                String[] providers = new String[] {
                    LocationManager.GPS_PROVIDER,
                    LocationManager.NETWORK_PROVIDER
                };
                for (String provider : providers) {
                    Location loc = lm.getLastKnownLocation(provider);
                    if (loc != null) {
                        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) {
                            if (loc.isMock()) return true;
                        } else {
                            if (loc.isFromMockProvider()) return true;
                        }
                    }
                }
            } catch (SecurityException ignored) {
                return false;
            } catch (Exception ignored) {
                return false;
            }
            return false;
        }
    }
}
