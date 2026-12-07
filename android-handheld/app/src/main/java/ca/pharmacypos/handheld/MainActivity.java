package ca.pharmacypos.handheld;

import android.Manifest;
import android.content.ActivityNotFoundException;
import android.content.pm.PackageManager;
import android.net.Uri;
import android.os.Bundle;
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

import org.json.JSONArray;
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
    private TextView connection, status;
    private EditText barcode;
    private Button pair, refreshConnection, scan, lookup, retry, add;
    /* Every job tile is enabled or disabled together — they all need the
       same thing (a paired till and no count waiting), so naming them one
       by one only creates a tile somebody forgets to disable. */
    private final java.util.List<Button> tiles = new java.util.ArrayList<>();
    private ProductScreen screen;
    /* Set when a tile asked for a job before a product was chosen. The scan
       that follows carries it, so "Adjustment" lands on the adjustment form
       rather than dropping the pharmacist on a screen to navigate again. */
    private String intent;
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

        /* The home screen is the job list (2.1.56). Every tile here does
           something this POS can actually do. There is deliberately no tile
           for purchase orders, expiry dates or recalls: the POS keeps no
           record behind them yet, and a button that exists only to explain
           why it cannot work is worse than no button. */
        LinearLayout products = section(panel, "What do you need to do?",
                "Scan an item to see its stock, count it, adjust it or edit its details.");
        scan = button(products, "Scan product", true, () -> startScan(false));
        barcode = input(products, "Or enter a barcode");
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

        /* The job grid. Each tile does something this POS can answer today;
           a tile that asks for a product scans for one first. Purchase orders,
           expiry checks and recalls are NOT here — the POS keeps no purchase
           order, expiry date or lot number, so those tiles could only open a
           page explaining themselves, which teaches staff to distrust the
           rest of the grid. They arrive with the records behind them. */
        LinearLayout jobs = section(panel, "Stock jobs", null);
        LinearLayout first = tileRow(jobs);
        tile(first, "Receive stock", () -> openBatch(false));
        tile(first, "Add to order", () -> withProduct("order"));
        tile(first, "Stock count", () -> withProduct("count"));
        LinearLayout second = tileRow(jobs);
        tile(second, "Adjustment", () -> withProduct("adjust"));
        tile(second, "Price check", () -> withProduct("price"));
        tile(second, "Print labels", () -> openBatch(true));
        LinearLayout third = tileRow(jobs);
        tile(third, "Shelf location", () -> withProduct("location"));
        tile(third, "Low stock", this::showLowStock);
        tile(third, "Returns", () -> withProduct("returns"));
        LinearLayout fourth = tileRow(jobs);
        tile(fourth, "Activity", this::showActivity);
        button(panel, "Help & setup", false, this::showHelp);

        /* Only shown when a count could not be confirmed. It reuses the SAME
           request id, so a reply lost on the way back cannot apply the count
           twice — which is why it is a button of its own rather than asking
           for the number again. */
        retry = button(panel, "Retry same count", true, () -> submitCount(null));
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
                "Look up the product. On the product screen, enter the total physically on the shelf and tap Save shelf count. "
                + "This sets the total on hand, and records what you counted against what the POS expected.");
        section(guide, "Adjust stock",
                "On the product screen, tap Adjust stock for anything that is not a sale or a delivery \u2014 damaged, expired, "
                + "loss, a return to the supplier. Enter the number of units as a positive figure; the reason you choose decides "
                + "whether stock goes up or down. Every adjustment is recorded on the POS against your name.");
        section(guide, "Start from a tile",
                "Stock count, Adjustment, Price check, Shelf location and Returns all scan first: tap the tile, scan the product, "
                + "and you land on that job. Purchase orders, expiry checks and recalls are not offered yet \u2014 the POS keeps "
                + "no purchase order, expiry date or lot number to answer them with.");
        section(guide, "Ask for more stock",
                "Tap Add to order, scan the product and enter how many units are needed. The line appears at the top of "
                + "Reports \u2192 Order Suggestions on the Windows POS, where it is reviewed and sent to the wholesaler. "
                + "It stays there until somebody marks it ordered.");
        section(guide, "See what has been happening",
                "Tap Activity for every stock movement across the shop in the last 30 days \u2014 sales, deliveries, counts and "
                + "adjustments, newest first.");
        section(guide, "See what is running out",
                "Tap Low stock for everything at or below its reorder point. Tap a line to open that product.");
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

    private LinearLayout tileRow(LinearLayout panel) {
        LinearLayout holder = new LinearLayout(this);
        holder.setOrientation(LinearLayout.HORIZONTAL);
        panel.addView(holder, PdaStyle.row(this, 8));
        return holder;
    }

    private Button tile(LinearLayout holder, String label, Runnable action) {
        Button button = new Button(this);
        button.setText(label);
        PdaStyle.button(button, false);
        button.setMinHeight(PdaStyle.dp(this, 72));
        button.setTextSize(14);
        button.setMaxLines(2);
        button.setPaddingRelative(PdaStyle.dp(this, 4), PdaStyle.dp(this, 8),
                PdaStyle.dp(this, 4), PdaStyle.dp(this, 8));
        button.setOnClickListener(view -> action.run());
        LinearLayout.LayoutParams params = new LinearLayout.LayoutParams(0, -2, 1);
        if (holder.getChildCount() > 0) params.setMarginStart(PdaStyle.dp(this, 8));
        holder.addView(button, params);
        tiles.add(button);
        return button;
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
        for (Button job : tiles) job.setEnabled(ready && pending == null);
        add.setEnabled(ready && pending == null);
        add.setVisibility(productPage != null && product == null ? View.VISIBLE : View.GONE);
        retry.setEnabled(ready);
        retry.setVisibility(pending == null ? View.GONE : View.VISIBLE);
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
        if (!"available".equals(item.optString("availability"))) intent = null;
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
            case "available": {
                productPage = product = item;
                status.setText(item.optString("description"));
                String job = intent;
                intent = null;
                /* Returns are an adjustment with the reasons already in the
                   list, so both tiles land on the same form rather than the
                   POS growing a second way to record the same movement. */
                if ("order".equals(job)) addToOrder();
                else if ("adjust".equals(job) || "returns".equals(job)) adjustStock();
                else if ("location".equals(job)) editProduct();
                else openProductScreen();
                return;
            }
            default:
                status.setText("This barcode is unavailable for handheld editing. Check it on the POS.");
        }
    }

    /* A tile that needs a product: remember the job, then scan. */
    private void withProduct(String job) {
        if (pos == null || busy || pending != null) {
            status.setText(pending == null ? "Pair with the Windows POS first." :
                    "Retry the waiting count before starting another job.");
            return;
        }
        intent = job;
        startScan(false);
    }

    /* Add a product to the till's Order Suggestions. The POS already turns
       that list into a PharmaClik upload, so the phone adds a line to it
       rather than the POS growing a second way to order. */
    private void addToOrder() {
        if (busy || pos == null || product == null || productPage == null) return;
        final String code = lookedUpBarcode;
        LinearLayout form = new LinearLayout(this);
        form.setOrientation(LinearLayout.VERTICAL);
        int pad = PdaStyle.dp(this, 18);
        form.setPadding(pad, pad / 2, pad, pad);
        form.addView(PdaStyle.text(this, product.optString("description"), 15, R.color.pda_text, true));
        String onHand = product.isNull("quantity") ? "Untracked" : product.optString("quantity");
        form.addView(PdaStyle.text(this, onHand + " on hand", 13, R.color.pda_secondary_text, false),
                PdaStyle.row(this, 2));
        form.addView(PdaStyle.text(this, "Units to order", 14, R.color.pda_secondary_text, false),
                PdaStyle.row(this, 12));
        EditText units = new EditText(this);
        units.setHint("e.g. 12");
        units.setInputType(InputType.TYPE_CLASS_NUMBER);
        units.setSingleLine();
        PdaStyle.input(units);
        form.addView(units, PdaStyle.row(this, 4));
        form.addView(PdaStyle.text(this, "Note (optional)", 14, R.color.pda_secondary_text, false),
                PdaStyle.row(this, 12));
        EditText note = new EditText(this);
        note.setHint("Shelf empty");
        note.setSingleLine();
        PdaStyle.input(note);
        form.addView(note, PdaStyle.row(this, 4));
        TextView error = new TextView(this);
        error.setAccessibilityLiveRegion(View.ACCESSIBILITY_LIVE_REGION_POLITE);
        form.addView(error, PdaStyle.row(this, 8));
        ScrollView scroll = new ScrollView(this);
        scroll.addView(form);
        android.app.AlertDialog dialog = new android.app.AlertDialog.Builder(this)
                .setTitle("Add to order \u00b7 " + code)
                .setView(scroll).setNegativeButton("Cancel", null)
                .setPositiveButton("Add", null).create();
        dialog.show();
        dialog.getButton(android.app.AlertDialog.BUTTON_POSITIVE).setOnClickListener(view -> {
            String count = units.getText().toString().trim();
            if (!count.matches("[0-9]{1,6}") || Integer.parseInt(count) < 1) {
                error.setText("Enter how many units to order.");
                return;
            }
            try {
                JSONObject request = new JSONObject()
                        .put("requestId", UUID.randomUUID().toString())
                        .put("barcode", code)
                        .put("id", product.getInt("id"))
                        .put("source", product.getString("source"))
                        .put("qty", Integer.parseInt(count))
                        .put("note", note.getText().toString().trim());
                dialog.dismiss();
                execute(() -> {
                    JSONObject updated = pos.request("add-to-order", request);
                    return () -> {
                        showProduct(updated, code);
                        status.setText("Added to Order Suggestions on the POS.");
                    };
                });
            } catch (org.json.JSONException exception) {
                error.setText("Look up the product again before ordering it.");
            }
        });
    }

    private void showActivity() {
        if (busy || pos == null) return;
        execute(() -> {
            JSONObject reply = pos.request("activity", new JSONObject());
            return () -> renderActivity(reply.optJSONArray("rows"));
        });
    }

    private void renderActivity(JSONArray rows) {
        LinearLayout list = new LinearLayout(this);
        list.setOrientation(LinearLayout.VERTICAL);
        int pad = PdaStyle.dp(this, 18);
        list.setPadding(pad, pad / 2, pad, pad);
        if (rows == null || rows.length() == 0) {
            list.addView(PdaStyle.text(this, "No stock has moved in the last 30 days.",
                    14, R.color.pda_secondary_text, false));
        }
        for (int i = 0; rows != null && i < rows.length(); i++) {
            JSONObject entry = rows.optJSONObject(i);
            if (entry == null) continue;
            LinearLayout line = new LinearLayout(this);
            line.setOrientation(LinearLayout.HORIZONTAL);
            LinearLayout left = new LinearLayout(this);
            left.setOrientation(LinearLayout.VERTICAL);
            left.addView(PdaStyle.text(this, entry.optString("description"), 14, R.color.pda_text, true));
            String when = entry.optString("date", "").replace('T', ' ');
            if (when.length() > 16) when = when.substring(0, 16);
            String who = entry.optString("staff", "");
            left.addView(PdaStyle.text(this,
                    entry.optString("label") + "  \u00b7  " + when + (who.isEmpty() ? "" : "  \u00b7  " + who),
                    12, R.color.pda_secondary_text, false));
            line.addView(left, new LinearLayout.LayoutParams(0, -2, 1));
            String change = "count".equals(entry.optString("type"))
                    ? "counted " + entry.optString("counted")
                    : (entry.optDouble("qty", 0) > 0 ? "+" : "") + entry.optString("qty");
            TextView amount = PdaStyle.text(this, change, 14, R.color.pda_text, true);
            amount.setGravity(Gravity.END);
            line.addView(amount);
            list.addView(line, PdaStyle.row(this, 12));
        }
        ScrollView scroll = new ScrollView(this);
        scroll.addView(list);
        new android.app.AlertDialog.Builder(this).setTitle("Recent stock activity")
                .setView(scroll).setPositiveButton("Close", null).show();
    }

    private void openProductScreen() {
        if (productPage == null || lookedUpBarcode == null) return;
        screen = new ProductScreen(this, lookedUpBarcode, productPage, new ProductScreen.Actions() {
            @Override public void count(String counted) { countShelf(counted); }
            @Override public void adjust() { adjustStock(); }
            @Override public void order() { addToOrder(); }
            @Override public void edit() { editProduct(); }
        });
        screen.show();
    }

    private void adjustStock() {
        if (busy || pos == null || product == null || productPage == null) return;
        final String code = lookedUpBarcode;
        new StockAdjust(this, code, productPage, request -> execute(() -> {
            JSONObject updated = pos.request("stock-adjust", request);
            return () -> {
                showProduct(updated, code);
                status.setText("Stock adjusted on the POS.");
            };
        })).show();
    }

    private void showLowStock() {
        if (busy || pos == null) return;
        execute(() -> {
            JSONObject reply = pos.request("low-stock", new JSONObject());
            return () -> renderLowStock(reply.optJSONArray("rows"));
        });
    }

    private void renderLowStock(JSONArray rows) {
        LinearLayout list = new LinearLayout(this);
        list.setOrientation(LinearLayout.VERTICAL);
        int pad = PdaStyle.dp(this, 18);
        list.setPadding(pad, pad / 2, pad, pad);
        if (rows == null || rows.length() == 0) {
            list.addView(PdaStyle.text(this, "Nothing is at or below its reorder point.",
                    14, R.color.pda_secondary_text, false));
        }
        for (int i = 0; rows != null && i < rows.length(); i++) {
            JSONObject item = rows.optJSONObject(i);
            if (item == null) continue;
            String code = item.optString("barcode", "");
            Button line = new Button(this);
            line.setText(item.optString("description") + "\n"
                    + item.optString("onHand") + " on hand \u00b7 reorder at " + item.optString("threshold")
                    + (item.optString("location", "").isEmpty() ? "" : " \u00b7 " + item.optString("location")));
            PdaStyle.button(line, false);
            line.setGravity(Gravity.START | Gravity.CENTER_VERTICAL);
            /* A row with no barcode cannot be looked up from here — it is
               shown, and says so, rather than being dropped from a list the
               pharmacy is using to decide what to order. */
            line.setEnabled(!code.isEmpty());
            line.setOnClickListener(view -> {
                barcode.setText(code);
                lookup();
            });
            list.addView(line, PdaStyle.row(this, 8));
        }
        ScrollView scroll = new ScrollView(this);
        scroll.addView(list);
        new android.app.AlertDialog.Builder(this).setTitle("Low stock")
                .setView(scroll).setPositiveButton("Close", null).show();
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

    private void countShelf(String counted) {
        if (pos == null || product == null || busy || pending != null) return;
        if (!counted.matches("[0-9]{1,6}")) {
            status.setText("Enter the counted total in whole units, then save again.");
            openProductScreen();
            return;
        }
        new android.app.AlertDialog.Builder(this)
                .setTitle("Save shelf count?")
                .setMessage(product.optString("description") + "\nCounted quantity: " + Integer.parseInt(counted))
                .setNegativeButton("Cancel", (dialog, which) -> openProductScreen())
                .setPositiveButton("Save", (dialog, which) -> submitCount(counted))
                .show();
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
        if (screen != null) screen.close();
        screen = null;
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
