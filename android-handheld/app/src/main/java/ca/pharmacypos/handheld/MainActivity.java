package ca.pharmacypos.handheld;

import android.os.Bundle;
import android.graphics.BitmapFactory;
import android.text.InputType;
import android.view.View;
import android.view.inputmethod.EditorInfo;
import android.widget.Button;
import android.widget.EditText;
import android.widget.LinearLayout;
import android.widget.ImageView;
import android.widget.ScrollView;
import android.widget.TextView;
import androidx.activity.ComponentActivity;
import androidx.activity.result.ActivityResultLauncher;
import androidx.activity.result.contract.ActivityResultContracts;
import com.journeyapps.barcodescanner.ScanContract;
import com.journeyapps.barcodescanner.ScanOptions;

import org.json.JSONObject;

import java.net.SocketException;
import java.net.SocketTimeoutException;
import java.util.UUID;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import java.util.function.Consumer;
import javax.net.ssl.SSLException;

public final class MainActivity extends ComponentActivity {
    private final ExecutorService network = Executors.newSingleThreadExecutor();
    private InventoryConnection pos;
    private JSONObject product;
    private JSONObject productPage;
    private ProductEditor editor;
    private ScanBatch batch;
    private JSONObject pending;
    private String lookedUpBarcode;
    private TextView status, details;
    private ImageView photo;
    private EditText barcode, quantity;
    private Button pair, scan, lookup, save, edit, receive, labels;
    private boolean pairingScan, batchScan, busy;

    private final ActivityResultLauncher<String> photoPicker = registerForActivityResult(
            new ActivityResultContracts.GetContent(), uri -> {
                if (uri != null && editor != null) editor.selectPhoto(uri);
            });

    private final ActivityResultLauncher<ScanOptions> scanner = registerForActivityResult(
            new ScanContract(), result -> {
                String value = result.getContents();
                if (batchScan) {
                    batchScan = false;
                    if (value != null && batch != null) batch.scan(value, true);
                    return;
                }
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
        title.setTextColor(0xff173c2d);
        title.setTypeface(null, android.graphics.Typeface.BOLD);
        panel.addView(title);
        status = new TextView(this);
        status.setAccessibilityLiveRegion(View.ACCESSIBILITY_LIVE_REGION_POLITE);
        status.setText("Pair with the Windows POS to start.");
        panel.addView(status);
        pair = button(panel, "Pair with the Windows POS", () -> startScan(true));
        section(panel, "Delivery and printing", "Use the same till you paired with.");
        receive = button(panel, "Receive Order", () -> openBatch(false));
        hint(panel, "Scan a delivery, review quantities, and post the batch to stock.");
        labels = button(panel, "Shelf Tags / Price Stickers", () -> openBatch(true));
        hint(panel, "Scan several products, set label copies, and send them to Windows for printing.");
        section(panel, "Product lookup", "View a product, edit its details and photo, or add a new barcode.");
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
        photo = new ImageView(this);
        photo.setAdjustViewBounds(true);
        photo.setMaxHeight((int) (180 * getResources().getDisplayMetrics().density));
        photo.setContentDescription("Product photo");
        panel.addView(photo);
        edit = button(panel, "Edit product", this::editProduct);
        section(panel, "Shelf count", "Set the total physically on the shelf. Use Receive Order for incoming stock.");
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
        button.setAllCaps(false);
        button.setOnClickListener(view -> action.run());
        panel.addView(button);
        return button;
    }

    private void section(LinearLayout panel, String title, String description) {
        TextView heading = new TextView(this);
        heading.setText(title);
        heading.setTextSize(18);
        heading.setTextColor(0xff173c2d);
        heading.setTypeface(null, android.graphics.Typeface.BOLD);
        LinearLayout.LayoutParams spacing = new LinearLayout.LayoutParams(-1, -2);
        spacing.topMargin = (int) (18 * getResources().getDisplayMetrics().density);
        panel.addView(heading, spacing);
        hint(panel, description);
    }

    private void hint(LinearLayout panel, String description) {
        TextView hint = new TextView(this);
        hint.setText(description);
        hint.setTextColor(0xff46564e);
        panel.addView(hint);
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
        receive.setEnabled(ready && pending == null);
        labels.setEnabled(ready && pending == null);
        edit.setEnabled(ready && pending == null);
        edit.setVisibility(productPage == null ? View.GONE : View.VISIBLE);
        edit.setText(product == null ? "Add product" : "Edit product");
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

    private void openBatch(boolean printingLabels) {
        if (pos == null || busy) return;
        batch = new ScanBatch(this, pos.tillId, printingLabels, () -> {
            batchScan = true;
            ScanOptions options = new ScanOptions();
            options.setDesiredBarcodeFormats(ScanOptions.PRODUCT_CODE_TYPES);
            options.setPrompt(printingLabels ? "Scan the next product · Back to review labels"
                    : "Scan the next retail unit · Back to review the order");
            scanner.launch(options);
        }, this::receiveRequest);
        batch.show();
    }

    private void receiveRequest(String path, JSONObject body, Consumer<JSONObject> success,
                                Consumer<Exception> failure) {
        final InventoryConnection connection = pos;
        execute(() -> {
            JSONObject response = connection.request(path, body);
            return () -> {
                status.setText("Connected to the POS.");
                success.accept(response);
            };
        }, error -> {
            if (error instanceof InventoryConnection.ResponseException &&
                    (((InventoryConnection.ResponseException) error).status == 401 ||
                     ((InventoryConnection.ResponseException) error).status == 403)) {
                pos = null;
                clearProduct();
                batch.close();
                status.setText("Pair with the same till and administrator to resume the draft.");
            } else {
                status.setText("Connected to the POS.");
            }
            failure.accept(error);
        });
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
            JSONObject item = pos.request("product", new JSONObject().put("barcode", code));
            return () -> {
                showProduct(item, code);
            };
        });
    }

    private void showProduct(JSONObject item, String code) {
        clearProduct();
        lookedUpBarcode = code;
        switch (item.optString("availability")) {
            case "missing":
                productPage = item;
                status.setText("Barcode " + code + " is new. Choose Add product to create it.");
                return;
            case "available":
                productPage = product = item;
                String stock = item.isNull("quantity") ? "Untracked" : item.optString("quantity");
                details.setText(String.format(java.util.Locale.CANADA, "%s\nOn hand: %s    Price: $%.2f",
                        item.optString("description"), stock, item.optDouble("price", 0)));
                if (!item.isNull("photo")) {
                    byte[] jpeg = android.util.Base64.decode(item.optString("photo"), android.util.Base64.DEFAULT);
                    photo.setImageBitmap(BitmapFactory.decodeByteArray(jpeg, 0, jpeg.length));
                    photo.setVisibility(View.VISIBLE);
                }
                status.setText("Edit the product or enter the quantity physically counted.");
                return;
            default:
                status.setText("This barcode is unavailable for handheld editing. Check it on the POS.");
        }
    }

    private void editProduct() {
        if (busy || pos == null || productPage == null || !lookedUpBarcode.equals(barcode.getText().toString().trim())) {
            status.setText("Look up the barcode to edit it.");
            return;
        }
        final String code = lookedUpBarcode;
        editor = new ProductEditor(this, code, productPage, () -> photoPicker.launch("image/*"), request -> {
            editor = null;
            execute(() -> {
                JSONObject updated = pos.request("product-save", request);
                return () -> {
                    showProduct(updated, code);
                    status.setText("Product saved to the POS.");
                };
            });
        });
        editor.show();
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
        productPage = null;
        details.setText("");
        quantity.setText("");
        photo.setImageDrawable(null);
        photo.setVisibility(View.GONE);
    }

    private void execute(NetworkAction action) {
        execute(action, null);
    }

    private void execute(NetworkAction action, Consumer<Exception> failure) {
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
                    if (failure != null) {
                        failure.accept(error);
                        return;
                    }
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
            } catch (Exception error) {
                update = () -> {
                    if (failure != null) failure.accept(error);
                    else status.setText(connectionError(error));
                };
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

    static String connectionError(Exception error) {
        if (error instanceof SSLException) return "Could not verify the POS certificate. Check the phone’s date and time, then scan a fresh pairing QR.";
        if (error instanceof SocketTimeoutException || error instanceof SocketException) {
            return "Cannot reach the POS. Use staff Wi-Fi and check Windows Firewall for TCP port 38443.";
        }
        if (error instanceof SecurityException) return "Network access was blocked on this phone.";
        if (error instanceof IllegalArgumentException || error instanceof org.json.JSONException) {
            return "Invalid QR or POS response. Check that both the PDA and Windows POS are up to date.";
        }
        return "Could not communicate with the POS. Check that the POS is open and try again.";
    }

    private interface NetworkAction {
        Runnable run() throws Exception;
    }
}
