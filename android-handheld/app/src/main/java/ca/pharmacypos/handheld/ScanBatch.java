package ca.pharmacypos.handheld;

import android.app.Activity;
import android.app.AlertDialog;
import android.content.SharedPreferences;
import android.text.InputType;
import android.view.KeyEvent;
import android.view.View;
import android.view.inputmethod.EditorInfo;
import android.widget.Button;
import android.widget.EditText;
import android.widget.LinearLayout;
import android.widget.ScrollView;
import android.widget.TextView;

import org.json.JSONArray;
import org.json.JSONException;
import org.json.JSONObject;

import java.util.LinkedHashMap;
import java.util.Map;
import java.util.UUID;
import java.util.function.Consumer;

final class ScanBatch {
    private static final int MAX_LINES = 100;
    private static final int MAX_QUANTITY = 999999;
    private final Activity activity;
    private final SharedPreferences storage;
    private final Runnable camera;
    private final Request request;
    private final boolean labels;
    private final Map<String, JSONObject> lines = new LinkedHashMap<>();
    private JSONObject submitted;
    private AlertDialog dialog;
    private TextView status, summary;
    private EditText barcode;
    private Button scan, add;
    private LinearLayout list;
    private boolean busy;

    ScanBatch(Activity activity, String tillId, boolean labels, Runnable camera, Request request) {
        this.activity = activity;
        this.labels = labels;
        this.camera = camera;
        this.request = request;
        storage = activity.getSharedPreferences((labels ? "shelf-tags-" : "receive-") + tillId, Activity.MODE_PRIVATE);
    }

    void show() {
        LinearLayout panel = new LinearLayout(activity);
        panel.setOrientation(LinearLayout.VERTICAL);
        int pad = (int) (20 * activity.getResources().getDisplayMetrics().density);
        panel.setPadding(pad, pad / 2, pad, pad);
        status = new TextView(activity);
        status.setAccessibilityLiveRegion(View.ACCESSIBILITY_LIVE_REGION_POLITE);
        status.setText(labels ? "Scan products for labels. Each scan adds one label copy. Use Back to review the batch."
                : "Scan each stock unit. Use Back in the camera to review the order.");
        panel.addView(status);
        barcode = new EditText(activity);
        barcode.setSingleLine(true);
        barcode.setHint("Retail barcode");
        barcode.setInputType(InputType.TYPE_CLASS_NUMBER);
        PdaStyle.input(barcode);
        barcode.setImeOptions(EditorInfo.IME_ACTION_DONE);
        barcode.setOnEditorActionListener((view, action, event) -> {
            if (action == EditorInfo.IME_ACTION_DONE || event != null && event.getKeyCode() == KeyEvent.KEYCODE_ENTER) {
                if (event == null || event.getAction() == KeyEvent.ACTION_UP) scan(barcode.getText().toString(), false);
                return true;
            }
            return false;
        });
        panel.addView(barcode, PdaStyle.row(activity, 8));
        add = new Button(activity);
        add.setText("Add barcode");
        PdaStyle.button(add, false);
        add.setOnClickListener(view -> scan(barcode.getText().toString(), false));
        panel.addView(add, PdaStyle.row(activity, 8));
        scan = new Button(activity);
        scan.setText("Start scanning");
        PdaStyle.button(scan, true);
        scan.setOnClickListener(view -> camera.run());
        panel.addView(scan, PdaStyle.row(activity, 8));
        summary = new TextView(activity);
        panel.addView(summary, PdaStyle.row(activity, 12));
        list = new LinearLayout(activity);
        list.setOrientation(LinearLayout.VERTICAL);
        panel.addView(list);
        ScrollView scroll = new ScrollView(activity);
        scroll.addView(panel);
        dialog = new AlertDialog.Builder(activity).setTitle(labels ? "Shelf Tags / Price Stickers" : "Receive Order").setView(scroll)
                .setNegativeButton("Close", null).setPositiveButton("Review & confirm", null).create();
        restore();
        dialog.show();
        dialog.getButton(AlertDialog.BUTTON_POSITIVE).setOnClickListener(view -> confirm());
        render();
    }

    void close() {
        dialog.dismiss();
    }

    void scan(String value, boolean resumeCamera) {
        if (busy || submitted != null || !dialog.isShowing()) return;
        String code = value.trim();
        if (!code.matches("[0-9]{8,14}")) {
            status.setText("Scan a retail UPC or EAN barcode.");
            return;
        }
        try {
            setBusy(true, "Looking up " + code + "…");
            request.send("lookup", new JSONObject().put("barcode", code), item -> {
                try {
                    String key = key(item);
                    JSONObject line = lines.get(key);
                    if (line == null) {
                        if (lines.size() == MAX_LINES) {
                            setBusy(false, "This batch has 100 products. Confirm it before starting another.");
                            return;
                        }
                        line = new JSONObject().put("barcode", code).put("id", item.getInt("id"))
                                .put("source", item.getString("source")).put("description", item.getString("description"))
                                .put("quantity", 0);
                    }
                    int quantity = line.getInt("quantity") + 1;
                    if (labels && total() >= 300) {
                        setBusy(false, "This batch has 300 labels. Send it before adding more.");
                        return;
                    }
                    if (quantity > MAX_QUANTITY) {
                        setBusy(false, "Maximum quantity reached for this product.");
                        return;
                    }
                    line.put("quantity", quantity);
                    lines.put(key, line);
                    persist();
                    barcode.setText("");
                    setBusy(false, line.getString("description") + " · " + quantity + " in draft");
                    if (resumeCamera && dialog.isShowing()) camera.run();
                } catch (JSONException error) {
                    setBusy(false, "The POS returned incomplete product details.");
                }
            }, error -> handleLookupError(code, resumeCamera, error));
        } catch (JSONException error) {
            setBusy(false, "Check the barcode.");
        }
    }

    private void handleLookupError(String code, boolean resumeCamera, Exception error) {
        if (labels || !(error instanceof InventoryConnection.ResponseException) ||
                ((InventoryConnection.ResponseException) error).status != 404) {
            setBusy(false, responseError(error));
            return;
        }
        try {
            // The lightweight lookup returns 404 for missing and restricted products.
            request.send("product", new JSONObject().put("barcode", code), product -> {
                if (!"missing".equals(product.optString("availability"))) {
                    setBusy(false, "This product is unavailable for handheld receiving. Check it in the POS.");
                    return;
                }
                barcode.setText("");
                setBusy(false, "Product not found · " + code);
                if (!dialog.isShowing()) return;
                new AlertDialog.Builder(activity)
                        .setTitle("Product not found")
                        .setMessage("Barcode " + code + " is not in POS Products. Add it in Product lookup before receiving it.")
                        .setPositiveButton(resumeCamera ? "Scan next" : "OK", (popup, which) -> {
                            if (resumeCamera && dialog.isShowing()) camera.run();
                        })
                        .show();
            }, failure -> setBusy(false, responseError(failure)));
        } catch (JSONException invalidBarcode) {
            setBusy(false, "Check the barcode.");
        }
    }

    private void render() {
        if (!dialog.isShowing()) return;
        boolean editable = !busy && submitted == null;
        scan.setEnabled(editable);
        barcode.setEnabled(editable);
        add.setEnabled(editable);
        dialog.setCancelable(!busy);
        dialog.getButton(AlertDialog.BUTTON_NEGATIVE).setEnabled(!busy);
        Button confirm = dialog.getButton(AlertDialog.BUTTON_POSITIVE);
        confirm.setText(submitted == null ? (labels ? "Review labels" : "Review & confirm")
                : (labels ? "Retry same batch" : "Retry same receipt"));
        confirm.setEnabled(!busy && !lines.isEmpty());
        summary.setText(lines.size() + " products · " + total() + (labels ? " labels" : " units"));
        list.removeAllViews();
        for (JSONObject line : lines.values()) {
            Button row = new Button(activity);
            PdaStyle.button(row, false);
            row.setText(line.optString("description") + " · " + line.optInt("quantity"));
            row.setEnabled(editable);
            row.setOnClickListener(view -> edit(line));
            list.addView(row, PdaStyle.row(activity, 6));
        }
    }

    private void edit(JSONObject line) {
        EditText quantity = new EditText(activity);
        quantity.setInputType(InputType.TYPE_CLASS_NUMBER);
        quantity.setText(line.optString("quantity"));
        new AlertDialog.Builder(activity).setTitle(line.optString("description")).setView(quantity)
                .setNegativeButton("Cancel", null).setNeutralButton("Remove", (d, w) -> {
                    lines.remove(key(line));
                    persist();
                    render();
                }).setPositiveButton("Update quantity", (d, w) -> {
                    try {
                        int count = Integer.parseInt(quantity.getText().toString());
                        if (count < 1 || count > MAX_QUANTITY) throw new NumberFormatException();
                        if (labels && total() - line.optInt("quantity") + count > 300) {
                            status.setText("A batch can contain up to 300 labels.");
                            return;
                        }
                        line.put("quantity", count);
                        persist();
                        render();
                    } catch (JSONException | NumberFormatException error) {
                        status.setText("Enter a quantity from 1 to " + MAX_QUANTITY + ".");
                    }
                }).show();
    }

    private void confirm() {
        if (submitted != null) {
            sendReceipt();
            return;
        }
        StringBuilder review = new StringBuilder();
        for (JSONObject line : lines.values()) {
            review.append(line.optInt("quantity")).append(" × ").append(line.optString("description")).append('\n');
        }
        String title = labels ? "Send " + total() + " labels to the POS?" : "Receive " + total() + " units?";
        new AlertDialog.Builder(activity).setTitle(title)
                .setMessage(review.toString().trim()).setNegativeButton("Keep scanning", null)
                .setPositiveButton(labels ? "Send to POS" : "Confirm & post", (d, w) -> {
                    try {
                        JSONArray receiptLines = new JSONArray();
                        for (JSONObject line : lines.values()) {
                            receiptLines.put(new JSONObject().put("barcode", line.getString("barcode"))
                                    .put("id", line.getInt("id")).put("source", line.getString("source"))
                                    .put("quantity", line.getInt("quantity")));
                        }
                        submitted = new JSONObject().put("requestId", UUID.randomUUID().toString())
                                .put("lines", receiptLines);
                        sendReceipt();
                    } catch (JSONException error) {
                        status.setText("Could not prepare the receipt.");
                    }
                }).show();
    }

    private void sendReceipt() {
        if (!persist()) {
            setBusy(false, "Could not save the receipt on this device. Try again before posting.");
            return;
        }
        setBusy(true, labels ? "Sending labels to the POS…" : "Posting the receipt to the POS…");
        request.send(labels ? "shelf-tags" : "receive-order", submitted, response -> {
            if (!response.optBoolean("saved")) {
                setBusy(false, "The POS did not confirm the save. Retry the same batch.");
                return;
            }
            int units = total();
            submitted = null;
            lines.clear();
            persist();
            setBusy(false, labels ? "Sent " + units + " labels. On Windows, open Printing → Shelf Tags and add the batch to products."
                    : "Received " + units + " units into POS stock.");
        }, error -> {
            if (error instanceof InventoryConnection.ResponseException &&
                    ((InventoryConnection.ResponseException) error).status == 422) {
                submitted = null;
                persist();
            }
            setBusy(false, responseError(error));
        });
    }

    private void setBusy(boolean value, String message) {
        busy = value;
        status.setText(message);
        render();
    }

    private int total() {
        int count = 0;
        for (JSONObject line : lines.values()) count += line.optInt("quantity");
        return count;
    }

    private boolean persist() {
        SharedPreferences.Editor edit = storage.edit().putString("lines", new JSONArray(lines.values()).toString());
        if (submitted == null) edit.remove("submitted");
        else edit.putString("submitted", submitted.toString());
        return edit.commit();
    }

    private void restore() {
        try {
            String saved = storage.getString("submitted", null);
            submitted = saved == null ? null : new JSONObject(saved);
            JSONArray draft = new JSONArray(storage.getString("lines", "[]"));
            for (int i = 0; i < draft.length(); i++) {
                JSONObject line = draft.getJSONObject(i);
                lines.put(key(line), line);
            }
            if (submitted != null) status.setText("A batch is awaiting confirmation. Retry it to check whether it was saved.");
        } catch (JSONException error) {
            status.setText("Could not read the saved receiving draft.");
        }
    }

    private static String key(JSONObject item) {
        return item.optString("source") + ":" + item.optInt("id");
    }

    private static String responseError(Exception error) {
        if (error instanceof InventoryConnection.ResponseException) {
            if (((InventoryConnection.ResponseException) error).status == 404) {
                return "Barcode or receiving operation unavailable. Check the product or update the Windows POS.";
            }
            return error.getMessage();
        }
        return MainActivity.connectionError(error);
    }

    interface Request {
        void send(String path, JSONObject body, Consumer<JSONObject> success, Consumer<Exception> failure);
    }
}
