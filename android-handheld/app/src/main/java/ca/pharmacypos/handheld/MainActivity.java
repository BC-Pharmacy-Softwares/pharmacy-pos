package ca.pharmacypos.handheld;

import android.Manifest;
import android.content.ActivityNotFoundException;
import android.content.pm.PackageManager;
import android.net.Uri;
import android.os.Bundle;
import android.graphics.BitmapFactory;
import android.text.InputType;
import android.view.Gravity;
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
import androidx.core.content.FileProvider;
import com.journeyapps.barcodescanner.ScanContract;
import com.journeyapps.barcodescanner.ScanOptions;

import org.json.JSONObject;

import java.io.File;
import java.io.IOException;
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
    private TextView connection, status, details;
    private ImageView photo;
    private EditText barcode, quantity;
    private Button pair, refreshConnection, scan, lookup, save, add, edit, receive, labels;
    private boolean pairingScan, batchScan, busy, connectionLost;

    private final ActivityResultLauncher<String> photoPicker = registerForActivityResult(
            new ActivityResultContracts.GetContent(), uri -> {
                if (uri != null && editor != null) editor.selectPhoto(uri);
            });

    private File cameraFile;
    private Uri cameraUri;

    private final ActivityResultLauncher<Uri> camera = registerForActivityResult(
            new ActivityResultContracts.TakePicture(), saved -> {
                try {
                    if (saved && editor != null && cameraUri != null) editor.selectPhoto(cameraUri);
                } finally {
                    clearCameraFile();
                }
            });

    private final ActivityResultLauncher<String> cameraPermission = registerForActivityResult(
            new ActivityResultContracts.RequestPermission(), granted -> {
                if (granted) openPhotoCamera();
                else if (editor != null) editor.photoError("Allow camera access to take a photo.");
            });

    private void takeProductPhoto() {
        if (checkSelfPermission(Manifest.permission.CAMERA) == PackageManager.PERMISSION_GRANTED) {
            openPhotoCamera();
        } else {
            cameraPermission.launch(Manifest.permission.CAMERA);
        }
    }

    private void openPhotoCamera() {
        if (editor == null || cameraFile != null) return;
        try {
            File directory = new File(getCacheDir(), "product-photos");
            if (!directory.isDirectory() && !directory.mkdirs()) throw new IOException();
            cameraFile = File.createTempFile("capture-", ".jpg", directory);
            cameraUri = FileProvider.getUriForFile(this, getPackageName() + ".photos", cameraFile);
            camera.launch(cameraUri);
        } catch (ActivityNotFoundException exception) {
            clearCameraFile();
            editor.photoError("No camera app is available. Choose a photo from the gallery.");
        } catch (IOException | IllegalArgumentException | SecurityException exception) {
            clearCameraFile();
            editor.photoError("Could not open the camera.");
        }
    }

    private void clearCameraFile() {
        if (cameraFile != null) cameraFile.delete();
        cameraFile = null;
        cameraUri = null;
    }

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
        scroll.setFillViewport(true);
        scroll.setBackgroundColor(getColor(R.color.pda_background));
        LinearLayout panel = new LinearLayout(this);
        panel.setOrientation(LinearLayout.VERTICAL);
        int padding = PdaStyle.dp(this, 16);
        panel.setPadding(padding, padding, padding, padding);
        scroll.addView(panel);
        setContentView(scroll);

        addHeader(panel);
        status = PdaStyle.text(this, "Pair with the Windows POS to start.", 14, R.color.pda_secondary_text, false);
        status.setAccessibilityLiveRegion(View.ACCESSIBILITY_LIVE_REGION_POLITE);
        panel.addView(status, PdaStyle.row(this, 10));
        pair = button(panel, "Pair with Windows POS", false, () -> startScan(true));
        refreshConnection = button(panel, "Refresh connection", false, this::refreshConnection);
        button(panel, "Help & setup", false, this::showHelp);
        LinearLayout products = section(panel, "Product lookup", "Find an item, edit its details or photo, or add a new barcode.");
        scan = button(products, "Scan product", true, () -> startScan(false));
        barcode = input(products, "Product barcode");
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
        lookup = button(products, "Look up barcode", false, this::lookup);
        add = button(products, "Add product", true, this::editProduct);
        details = PdaStyle.text(this, "", 16, R.color.pda_text, true);
        details.setVisibility(View.GONE);
        products.addView(details, PdaStyle.row(this, 10));
        photo = new ImageView(this);
        photo.setAdjustViewBounds(true);
        photo.setMaxHeight((int) (180 * getResources().getDisplayMetrics().density));
        photo.setContentDescription("Product photo");
        photo.setVisibility(View.GONE);
        products.addView(photo);
        edit = button(products, "Edit product", false, this::editProduct);

        LinearLayout delivery = section(panel, "Delivery and printing", null);
        receive = button(delivery, "Receive order", false, () -> openBatch(false));
        hint(delivery, "Scan a delivery and add the confirmed quantities to stock.");
        labels = button(delivery, "Shelf tags / price stickers", false, () -> openBatch(true));
        hint(delivery, "Send a batch of labels to the Windows POS for printing.");

        LinearLayout counts = section(panel, "Shelf count", "Look up a product first, then enter the total physically on the shelf.");
        quantity = input(counts, "Counted quantity");
        save = button(counts, "Save shelf count", true, this::save);
        refresh();
    }

    private void showHelp() {
        ScrollView scroll = new ScrollView(this);
        LinearLayout guide = new LinearLayout(this);
        guide.setOrientation(LinearLayout.VERTICAL);
        int pad = PdaStyle.dp(this, 16);
        guide.setPadding(pad, 0, pad, pad);
        scroll.addView(guide);
        section(guide, "Pair with your till",
                "Connect to staff Wi-Fi. On Windows, sign in as an Admin and open Settings → Products & Checkout → Handheld Inventory. "
                + "Select the staff-network address, then tap Show pairing QR. Tap Pair with Windows POS on the phone and scan it within two minutes.");
        section(guide, "Look up a product",
                "Tap Scan product, or enter a barcode and tap Look up barcode. A match in the till’s catalogue or custom products shows the product details. "
                + "Use Edit product to change details or a photo. An unused barcode offers Add product.");
        section(guide, "Count a shelf",
                "Look up the product. Enter the total physically on the shelf and tap Save shelf count. "
                + "This sets the total on hand.");
        section(guide, "Receive an order",
                "Tap Receive order and scan each retail unit. Use Back in the camera to review, tap a line to adjust the quantity, then choose Review & confirm → Confirm & post. "
                + "This adds units to front-shop POS stock. Receive dispensing stock in WinRx.");
        section(guide, "Print shelf tags",
                "Tap Shelf tags / price stickers, scan products, then review and send the batch. "
                + "On Windows, open Settings → Printing → Shelf Tags, add the batch to products, then print.");
        section(guide, "Troubleshoot a connection",
                "Keep the POS open and use staff Wi-Fi. If the session ends, pair again with a fresh QR. "
                + "If a receipt is awaiting confirmation, reconnect to the same till with the same administrator and retry that receipt.");
        new android.app.AlertDialog.Builder(this).setTitle("Help & setup")
                .setView(scroll).setPositiveButton("Done", null).show();
    }

    @Override protected void onSaveInstanceState(Bundle state) {
        state.putBoolean("pairingScan", pairingScan);
        super.onSaveInstanceState(state);
    }

    @Override protected void onDestroy() {
        network.shutdownNow();
        super.onDestroy();
    }

    private void addHeader(LinearLayout panel) {
        LinearLayout header = new LinearLayout(this);
        header.setGravity(Gravity.CENTER_VERTICAL);
        header.setBackground(PdaStyle.shape(this, R.color.pda_green, 22, 0));
        int pad = PdaStyle.dp(this, 16);
        header.setPaddingRelative(pad, pad, pad, pad);
        ImageView logo = new ImageView(this);
        logo.setImageResource(R.mipmap.ic_launcher);
        logo.setScaleType(ImageView.ScaleType.FIT_CENTER);
        int size = PdaStyle.dp(this, 44);
        header.addView(logo, new LinearLayout.LayoutParams(size, size));
        LinearLayout brand = new LinearLayout(this);
        brand.setOrientation(LinearLayout.VERTICAL);
        LinearLayout.LayoutParams spacing = new LinearLayout.LayoutParams(0, -2, 1);
        spacing.setMarginStart(PdaStyle.dp(this, 12));
        header.addView(brand, spacing);
        brand.addView(PdaStyle.text(this, getString(R.string.app_name), 22, R.color.pda_surface, true));
        connection = PdaStyle.text(this, "", 13, R.color.pda_surface, true);
        int inset = PdaStyle.dp(this, 8);
        connection.setPaddingRelative(inset, PdaStyle.dp(this, 3), inset, PdaStyle.dp(this, 3));
        LinearLayout.LayoutParams badge = new LinearLayout.LayoutParams(-2, -2);
        badge.topMargin = PdaStyle.dp(this, 5);
        brand.addView(connection, badge);
        panel.addView(header, PdaStyle.row(this, 0));
    }

    private Button button(LinearLayout panel, String label, boolean primary, Runnable action) {
        Button button = new Button(this);
        button.setText(label);
        PdaStyle.button(button, primary);
        button.setOnClickListener(view -> action.run());
        panel.addView(button, PdaStyle.row(this, 8));
        return button;
    }

    private LinearLayout section(LinearLayout panel, String title, String description) {
        LinearLayout section = new LinearLayout(this);
        section.setOrientation(LinearLayout.VERTICAL);
        int pad = PdaStyle.dp(this, 14);
        section.setPaddingRelative(pad, pad, pad, pad);
        section.setBackground(PdaStyle.shape(this, R.color.pda_surface, 18, R.color.pda_outline));
        section.addView(PdaStyle.text(this, title, 18, R.color.pda_green, true));
        if (description != null) hint(section, description);
        panel.addView(section, PdaStyle.row(this, 12));
        return section;
    }

    private void hint(LinearLayout panel, String description) {
        panel.addView(PdaStyle.text(this, description, 14, R.color.pda_secondary_text, false), PdaStyle.row(this, 4));
    }

    private EditText input(LinearLayout panel, String hint) {
        EditText field = new EditText(this);
        field.setHint(hint);
        field.setInputType(InputType.TYPE_CLASS_NUMBER);
        field.setSingleLine();
        PdaStyle.input(field);
        panel.addView(field, PdaStyle.row(this, 8));
        return field;
    }

    private void refresh() {
        boolean ready = pos != null && !busy;
        boolean connected = pos != null;
        connection.setText(connected ? (connectionLost ? "Connection interrupted" : "Connected") : "Not paired");
        connection.setTextColor(getColor(R.color.pda_green));
        connection.setBackground(PdaStyle.shape(this, connected && !connectionLost ? R.color.pda_soft_green : R.color.pda_soft_gold, 12, 0));
        pair.setText(connected ? "Pair another till" : "Pair with Windows POS");
        pair.setEnabled(!busy && pending == null);
        refreshConnection.setEnabled(!busy);
        scan.setEnabled(ready && pending == null);
        lookup.setEnabled(ready && pending == null);
        barcode.setEnabled(ready && pending == null);
        quantity.setEnabled(ready && product != null && pending == null);
        save.setEnabled(ready && product != null);
        receive.setEnabled(ready && pending == null);
        labels.setEnabled(ready && pending == null);
        edit.setEnabled(ready && pending == null);
        edit.setVisibility(product == null ? View.GONE : View.VISIBLE);
        add.setEnabled(ready && pending == null);
        add.setVisibility(productPage != null && product == null ? View.VISIBLE : View.GONE);
        save.setText(pending == null ? "Save shelf count" : "Retry same count");
    }

    private void refreshConnection() {
        if (busy) return;
        if (pos == null) {
            status.setText("Scan a fresh pairing QR from the Windows POS.");
            startScan(true);
            return;
        }
        // A read-only product lookup verifies the session on existing POS releases.
        String code = lookedUpBarcode == null ? "00000000" : lookedUpBarcode;
        execute(() -> {
            pos.request("product", new JSONObject().put("barcode", code));
            return () -> status.setText(pending == null ? "Connection refreshed."
                    : "Connection refreshed. Retry the same count to confirm it was saved.");
        });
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
                barcode.clearFocus();
                getSystemService(android.view.inputmethod.InputMethodManager.class)
                        .hideSoftInputFromWindow(barcode.getWindowToken(), 0);
                add.post(() -> {
                    if (add.isShown()) add.requestRectangleOnScreen(
                            new android.graphics.Rect(0, 0, add.getWidth(), add.getHeight()), false);
                });
                return;
            case "available":
                productPage = product = item;
                String stock = item.isNull("quantity") ? "Untracked" : item.optString("quantity");
                details.setText(String.format(java.util.Locale.CANADA, "%s\nOn hand: %s    Price: $%.2f",
                        item.optString("description"), stock, item.optDouble("price", 0)));
                details.setVisibility(View.VISIBLE);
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
        editor = new ProductEditor(this, code, productPage, this::takeProductPhoto,
                () -> photoPicker.launch("image/*"), request -> {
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
        details.setVisibility(View.GONE);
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
                Runnable success = action.run();
                update = () -> {
                    connectionLost = false;
                    success.run();
                };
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
                    connectionLost = pos != null && error instanceof java.io.IOException;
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
