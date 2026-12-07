package ca.pharmacypos.handheld;

import android.app.Activity;
import android.app.AlertDialog;
import android.text.InputType;
import android.widget.ArrayAdapter;
import android.widget.EditText;
import android.widget.LinearLayout;
import android.widget.ScrollView;
import android.widget.Spinner;
import android.widget.TextView;

import org.json.JSONArray;
import org.json.JSONException;
import org.json.JSONObject;

import java.util.ArrayList;
import java.util.List;
import java.util.UUID;
import java.util.function.Consumer;

/** Post a stock movement from the shelf: damaged, expired, loss, a return.
 *
 *  Units are entered as a POSITIVE count and the chosen type decides whether
 *  stock goes up or down — the POS applies the sign from the entry type, and a
 *  form that accepts "-2" is a form somebody eventually types "2" into.
 *
 *  The list of types is whatever the POS sent with the product. It is not
 *  hard-coded here: the till owns that list, and a second copy would let the
 *  phone offer a movement the POS refuses. */
final class StockAdjust {
    private final Activity activity;
    private final String barcode;
    private final JSONObject page;
    private final Consumer<JSONObject> post;
    private final List<String> values = new ArrayList<>();
    private Spinner type;
    private EditText units, reason;
    private TextView error;
    private AlertDialog dialog;

    StockAdjust(Activity activity, String barcode, JSONObject page, Consumer<JSONObject> post) {
        this.activity = activity;
        this.barcode = barcode;
        this.page = page;
        this.post = post;
    }

    /** True when this POS told us which movements it accepts. An older till
     *  sends no list and cannot take the request either, so the button that
     *  opens this screen stays hidden rather than failing on submit. */
    static boolean available(JSONObject page) {
        JSONObject stock = page == null ? null : page.optJSONObject("stock");
        JSONArray types = stock == null ? null : stock.optJSONArray("adjustTypes");
        return types != null && types.length() > 0;
    }

    void show() {
        JSONArray types = page.optJSONObject("stock").optJSONArray("adjustTypes");
        List<String> labels = new ArrayList<>();
        for (int i = 0; i < types.length(); i++) {
            JSONObject entry = types.optJSONObject(i);
            if (entry == null) continue;
            values.add(entry.optString("value"));
            labels.add(entry.optString("label"));
        }

        LinearLayout form = new LinearLayout(activity);
        form.setOrientation(LinearLayout.VERTICAL);
        int pad = PdaStyle.dp(activity, 18);
        form.setPadding(pad, pad / 2, pad, pad);

        form.addView(PdaStyle.text(activity, "What happened", 14, R.color.pda_secondary_text, false));
        type = new Spinner(activity);
        ArrayAdapter<String> adapter = new ArrayAdapter<>(activity,
                android.R.layout.simple_spinner_item, labels);
        adapter.setDropDownViewResource(android.R.layout.simple_spinner_dropdown_item);
        type.setAdapter(adapter);
        form.addView(type, PdaStyle.row(activity, 4));

        form.addView(PdaStyle.text(activity, "Units", 14, R.color.pda_secondary_text, false),
                PdaStyle.row(activity, 12));
        units = new EditText(activity);
        units.setHint("e.g. 2");
        units.setInputType(InputType.TYPE_CLASS_NUMBER);
        units.setSingleLine();
        PdaStyle.input(units);
        form.addView(units, PdaStyle.row(activity, 4));

        form.addView(PdaStyle.text(activity, "Reason", 14, R.color.pda_secondary_text, false),
                PdaStyle.row(activity, 12));
        reason = new EditText(activity);
        reason.setHint("Crushed in transit");
        reason.setSingleLine();
        PdaStyle.input(reason);
        form.addView(reason, PdaStyle.row(activity, 4));

        form.addView(PdaStyle.text(activity,
                "The movement type decides whether stock goes up or down. Enter the number of units as a positive figure.",
                12, R.color.pda_secondary_text, false), PdaStyle.row(activity, 10));

        error = new TextView(activity);
        error.setAccessibilityLiveRegion(android.view.View.ACCESSIBILITY_LIVE_REGION_POLITE);
        form.addView(error, PdaStyle.row(activity, 8));

        ScrollView scroll = new ScrollView(activity);
        scroll.addView(form);
        dialog = new AlertDialog.Builder(activity)
                .setTitle("Adjust stock · " + barcode)
                .setView(scroll).setNegativeButton("Cancel", null)
                .setPositiveButton("Post", null).create();
        dialog.show();
        dialog.getButton(AlertDialog.BUTTON_POSITIVE).setOnClickListener(view -> submit());
    }

    private void submit() {
        int index = type.getSelectedItemPosition();
        if (index < 0 || index >= values.size()) return;
        String entryType = values.get(index);
        String count = units.getText().toString().trim();
        String why = reason.getText().toString().trim();
        if (!count.matches("[0-9]{1,6}") || Integer.parseInt(count) < 1) {
            error.setText("Enter the number of units.");
            return;
        }
        if ("edit".equals(entryType) && why.isEmpty()) {
            error.setText("A manual correction needs a reason.");
            return;
        }
        try {
            JSONObject request = new JSONObject()
                    .put("requestId", UUID.randomUUID().toString())
                    .put("barcode", barcode)
                    .put("id", page.getInt("id"))
                    .put("source", page.getString("source"))
                    .put("entry_type", entryType)
                    .put("qty", Integer.parseInt(count))
                    .put("reason", why);
            dialog.dismiss();
            post.accept(request);
        } catch (JSONException exception) {
            error.setText("Look up the product again before adjusting it.");
        }
    }
}
