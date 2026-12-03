package ca.pharmacypos.handheld;

import android.os.Bundle;
import android.text.InputType;
import android.view.View;
import android.view.inputmethod.EditorInfo;
import android.widget.Button;
import android.widget.EditText;
import android.widget.LinearLayout;
import android.widget.ScrollView;
import android.widget.TextView;
import androidx.activity.ComponentActivity;
import androidx.activity.result.ActivityResultLauncher;
import com.journeyapps.barcodescanner.ScanContract;
import com.journeyapps.barcodescanner.ScanOptions;

import org.json.JSONObject;

import java.net.SocketException;
import java.net.SocketTimeoutException;
import java.util.UUID;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import javax.net.ssl.SSLException;

public final class MainActivity extends ComponentActivity {
    private final ExecutorService network = Executors.newSingleThreadExecutor();
    private InventoryConnection pos;
    private JSONObject product;
    private JSONObject pending;
    private String lookedUpBarcode;
    private TextView status, details;
    private EditText barcode, quantity;
    private Button pair, scan, lookup, save;
    private boolean pairingScan, busy;

    private final ActivityResultLauncher<ScanOptions> scanner = registerForActivityResult(
            new ScanContract(), result -> {
                String value = result.getContents();
                if (value == null) return;
                if (pairingScan) pair(value);
                else {
                    barcode.setText(value);
                    lookup();
                }
            });

    @Override public void onCreate(Bundle state) {
        super.onCreate(state);
        if (state != null) pairingScan = state.getBoolean("pairingScan");
        ScrollView scroll = new ScrollView(this);
        LinearLayout panel = new LinearLayout(this);
        panel.setOrientation(LinearLayout.VERTICAL);
        int padding = (int) (20 * getResources().getDisplayMetrics().density);
        panel.setPadding(padding, padding, padding, padding);
        scroll.addView(panel);
        setContentView(scroll);

        TextView title = new TextView(this);
        title.setText(R.string.app_name);
        title.setTextSize(26);
        panel.addView(title);
        status = new TextView(this);
        status.setAccessibilityLiveRegion(View.ACCESSIBILITY_LIVE_REGION_POLITE);
        status.setText("Pair with the Windows POS to start.");
        panel.addView(status);
        pair = button(panel, "Scan POS pairing QR", () -> startScan(true));
        barcode = input(panel, "Product barcode");
        barcode.setImeOptions(EditorInfo.IME_ACTION_SEARCH);
        barcode.setOnEditorActionListener((view, action, event) -> {
            if (action == EditorInfo.IME_ACTION_SEARCH ||
                    (event != null && event.getKeyCode() == android.view.KeyEvent.KEYCODE_ENTER &&
                            event.getAction() == android.view.KeyEvent.ACTION_UP)) {
                lookup();
                return true;
            }
            return false;
        });
        scan = button(panel, "Scan product", () -> startScan(false));
        lookup = button(panel, "Look up barcode", this::lookup);
        details = new TextView(this);
        details.setTextSize(18);
        panel.addView(details);
        quantity = input(panel, "Counted quantity");
        save = button(panel, "Save shelf count", this::save);
        refresh();
    }

    @Override protected void onSaveInstanceState(Bundle state) {
        state.putBoolean("pairingScan", pairingScan);
        super.onSaveInstanceState(state);
    }

    @Override protected void onDestroy() {
        network.shutdownNow();
        super.onDestroy();
    }

    private Button button(LinearLayout panel, String label, Runnable action) {
        Button button = new Button(this);
        button.setText(label);
        button.setOnClickListener(view -> action.run());
        panel.addView(button);
        return button;
    }

    private EditText input(LinearLayout panel, String hint) {
        EditText field = new EditText(this);
        field.setHint(hint);
        field.setInputType(InputType.TYPE_CLASS_NUMBER);
        field.setSingleLine();
        panel.addView(field);
        return field;
    }

    private void refresh() {
        boolean ready = pos != null && !busy;
        pair.setEnabled(!busy && pending == null);
        scan.setEnabled(ready && pending == null);
        lookup.setEnabled(ready && pending == null);
        barcode.setEnabled(ready && pending == null);
        quantity.setEnabled(ready && product != null && pending == null);
        save.setEnabled(ready && product != null);
        save.setText(pending == null ? "Save shelf count" : "Retry same count");
    }

    private void startScan(boolean isPairing) {
        pairingScan = isPairing;
        ScanOptions options = new ScanOptions();
        if (isPairing) options.setDesiredBarcodeFormats(ScanOptions.QR_CODE);
        else options.setDesiredBarcodeFormats(ScanOptions.PRODUCT_CODE_TYPES);
        options.setPrompt(isPairing ? "Scan the pairing QR on the POS" : "Scan a UPC or EAN");
        options.setBeepEnabled(true);
        scanner.launch(options);
    }

    private void pair(String value) {
        final JSONObject code;
        try {
            code = new JSONObject(value);
            if (!code.getString("code").matches("[a-fA-F0-9]{64}")) {
                throw new org.json.JSONException("Invalid pairing code");
            }
        } catch (org.json.JSONException error) {
            status.setText("Scan a fresh pairing QR from the Windows POS.");
            return;
        }
        execute(() -> {
            InventoryConnection next = new InventoryConnection(code);
            JSONObject response = next.request("pair", new JSONObject().put("code", code.getString("code")));
            next.session = response.getString("device");
            return () -> {
                pos = next;
                clearProduct();
                status.setText("Connected. Scan a product.");
                barcode.requestFocus();
            };
        });
    }

    private void lookup() {
        if (pos == null || busy || pending != null) return;
        String code = barcode.getText().toString().trim();
        if (!code.matches("[0-9]{8,14}")) {
            status.setText("Enter or scan a retail barcode.");
            return;
        }
        clearProduct();
        execute(() -> {
            JSONObject item = pos.request("lookup", new JSONObject().put("barcode", code));
            return () -> {
                product = item;
                lookedUpBarcode = code;
                String stock = item.isNull("quantity") ? "Untracked" : item.optString("quantity");
                details.setText(String.format(java.util.Locale.CANADA, "%s\nOn hand: %s    Price: $%.2f",
                        item.optString("description"), stock, item.optDouble("price", 0)));
                status.setText("Enter the quantity physically counted.");
                quantity.requestFocus();
            };
        });
    }

    private void save() {
        if (pos == null || product == null || busy) return;
        if (pending == null) {
            String counted = quantity.getText().toString().trim();
            if (!counted.matches("[0-9]{1,6}") ||
                    !lookedUpBarcode.equals(barcode.getText().toString().trim())) {
                status.setText("Look up the correct barcode and enter a valid count.");
                return;
            }
            new android.app.AlertDialog.Builder(this)
                    .setTitle("Save shelf count?")
                    .setMessage(product.optString("description") + "\nCounted quantity: " + Integer.parseInt(counted))
                    .setNegativeButton("Cancel", null)
                    .setPositiveButton("Save", (dialog, which) -> submitCount(counted))
                    .show();
            return;
        }
        submitCount(null);
    }

    private void submitCount(String counted) {
        try {
            if (pending == null) {
                pending = new JSONObject().put("barcode", lookedUpBarcode)
                        .put("id", product.getInt("id")).put("source", product.getString("source"))
                        .put("expected", product.get("quantity")).put("quantity", Integer.parseInt(counted))
                        .put("requestId", UUID.randomUUID().toString());
            }
            JSONObject request = pending;
            execute(() -> {
                pos.request("count", request);
                return () -> {
                    pending = null;
                    clearProduct();
                    barcode.setText("");
                    status.setText("Count saved. Scan the next product.");
                    barcode.requestFocus();
                };
            });
        } catch (org.json.JSONException error) {
            status.setText("Product details are incomplete. Look up the barcode again.");
        }
    }

    private void clearProduct() {
        product = null;
        details.setText("");
        quantity.setText("");
    }

    private void execute(NetworkAction action) {
        if (busy) return;
        busy = true;
        refresh();
        status.setText("Contacting POS…");
        network.execute(() -> {
            Runnable update;
            try {
                update = action.run();
            } catch (InventoryConnection.ResponseException error) {
                update = () -> {
                    if (error.status == 401 || error.status == 403) {
                        pending = null;
                        pos = null;
                        clearProduct();
                    } else if (error.status == 409 || error.status == 400) {
                        pending = null;
                        clearProduct();
                    }
                    status.setText(error.getMessage());
                };
            } catch (SSLException error) {
                update = () -> status.setText("Could not verify the POS certificate. Check the phone’s date and time, then scan a fresh pairing QR.");
            } catch (SocketTimeoutException | SocketException error) {
                update = () -> status.setText("Cannot reach the POS. Use staff Wi-Fi, select the till’s staff-network address, and check Windows Firewall for TCP port 38443.");
            } catch (SecurityException error) {
                update = () -> status.setText("Network access was blocked on this phone. Check the device’s network restrictions.");
            } catch (IllegalArgumentException | org.json.JSONException error) {
                update = () -> status.setText("Invalid QR or POS response. Scan a fresh pairing QR from the Windows POS.");
            } catch (Exception error) {
                update = () -> status.setText("Could not communicate with the POS. Check that the POS is open and try again.");
            }
            Runnable result = update;
            runOnUiThread(() -> {
                if (isDestroyed()) return;
                busy = false;
                result.run();
                refresh();
            });
        });
    }

    private interface NetworkAction {
        Runnable run() throws Exception;
    }
}
