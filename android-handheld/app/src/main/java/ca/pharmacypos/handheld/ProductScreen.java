package ca.pharmacypos.handheld;

import android.app.Activity;
import android.app.AlertDialog;
import android.graphics.BitmapFactory;
import android.text.InputType;
import android.util.Base64;
import android.widget.Button;
import android.widget.EditText;
import android.widget.ImageView;
import android.widget.LinearLayout;
import android.widget.ScrollView;
import android.widget.TextView;

import org.json.JSONArray;
import org.json.JSONObject;

import java.util.Locale;

/** The product screen: what the shelf holds, how it got there, and what can be
 *  done about it.
 *
 *  Every figure here is read from the POS reply. The only thing computed on the
 *  phone is the gross margin, which is arithmetic on two numbers already shown.
 *  Deliberately absent: "on order" and "nearest expiry" — the POS has no
 *  purchase order or expiry record to answer them with, and a number invented
 *  for a screen is worse than a line that is not there. */
final class ProductScreen {
    interface Actions {
        void count(String counted);
        void adjust();
        void order();
        void edit();
    }

    private final Activity activity;
    private final String barcode;
    private final JSONObject page;
    private final Actions actions;
    private AlertDialog dialog;
    private EditText counted;

    ProductScreen(Activity activity, String barcode, JSONObject page, Actions actions) {
        this.activity = activity;
        this.barcode = barcode;
        this.page = page;
        this.actions = actions;
    }

    void close() {
        if (dialog != null) dialog.dismiss();
        dialog = null;
    }

    void show() {
        JSONObject fields = page.optJSONObject("fields");
        JSONObject stock = page.optJSONObject("stock");
        LinearLayout body = column();
        int pad = PdaStyle.dp(activity, 18);
        body.setPadding(pad, pad / 2, pad, pad);

        if (!page.isNull("photo")) {
            byte[] jpeg = Base64.decode(page.optString("photo"), Base64.DEFAULT);
            ImageView image = new ImageView(activity);
            image.setAdjustViewBounds(true);
            image.setMaxHeight(PdaStyle.dp(activity, 160));
            image.setContentDescription("Product photo");
            image.setImageBitmap(BitmapFactory.decodeByteArray(jpeg, 0, jpeg.length));
            body.addView(image, PdaStyle.row(activity, 0));
        }

        String sku = fields == null ? "" : fields.optString("sku", "");
        body.addView(PdaStyle.text(activity, barcode + (sku.isEmpty() ? "" : "  ·  SKU " + sku),
                13, R.color.pda_secondary_text, false), PdaStyle.row(activity, 8));
        double price = fields == null ? 0 : fields.optDouble("price", 0);
        body.addView(PdaStyle.text(activity, money(price), 30, R.color.pda_text, true),
                PdaStyle.row(activity, 2));

        /* On hand first and largest: it is the question the handheld exists to
           answer, and "Untracked" has to be unmistakable from a zero. */
        String onHand = page.isNull("quantity") ? "Untracked" : page.optString("quantity");
        LinearLayout tiles = row();
        tile(tiles, "In stock", onHand);
        tile(tiles, "Reorder point", number(fields, "qty_threshold", "Not set"));
        tile(tiles, "Unit cost", fields == null || fields.isNull("unit_cost")
                ? "Not set" : money(fields.optDouble("unit_cost", 0)));
        body.addView(tiles, PdaStyle.row(activity, 14));

        LinearLayout more = row();
        tile(more, "Gross margin", margin(fields));
        String where = fields == null ? "" : fields.optString("location", "");
        tile(more, "Location", where.isEmpty() ? "Not set" : where);
        tile(more, "", "");
        body.addView(more, PdaStyle.row(activity, 10));

        if (stock != null) {
            line(body, "Last received", date(stock.optString("lastReceived", "")));
            line(body, "Sold in last " + stock.optInt("days", 30) + " days",
                    stock.optInt("soldUnits", 0) + " units");
            line(body, "Last counted", date(stock.optString("lastCounted", "")));
        }

        body.addView(PdaStyle.text(activity, "Shelf count", 16, R.color.pda_green, true),
                PdaStyle.row(activity, 18));
        body.addView(PdaStyle.text(activity, "Enter the total physically on the shelf.",
                13, R.color.pda_secondary_text, false), PdaStyle.row(activity, 2));
        counted = new EditText(activity);
        counted.setHint("Counted quantity");
        counted.setInputType(InputType.TYPE_CLASS_NUMBER);
        counted.setSingleLine();
        PdaStyle.input(counted);
        body.addView(counted, PdaStyle.row(activity, 8));
        action(body, "Save shelf count", true, () -> {
            String value = counted.getText().toString().trim();
            close();
            actions.count(value);
        });

        /* Hidden against an older till: it sent no list of movement types, so
           it cannot take the post either, and a button that always fails is
           worse than one that is not offered. */
        if (StockAdjust.available(page)) {
            action(body, "Adjust stock", false, () -> { close(); actions.adjust(); });
        }
        action(body, "Add to order", false, () -> { close(); actions.order(); });
        action(body, "Edit product", false, () -> { close(); actions.edit(); });

        if (stock != null) movements(body, stock.optJSONArray("movements"));

        ScrollView scroll = new ScrollView(activity);
        scroll.addView(body);
        dialog = new AlertDialog.Builder(activity)
                .setTitle(page.optJSONObject("fields") == null ? barcode
                        : page.optJSONObject("fields").optString("description", barcode))
                .setView(scroll).setNegativeButton("Close", null).create();
        dialog.show();
    }

    /** Stock movements, newest first — the history the ledger made possible.
     *  A count shows what was counted against what the book said, because the
     *  count row itself moves nothing and would otherwise read as a blank. */
    private void movements(LinearLayout body, JSONArray rows) {
        body.addView(PdaStyle.text(activity, "Stock movements", 16, R.color.pda_green, true),
                PdaStyle.row(activity, 18));
        if (rows == null || rows.length() == 0) {
            body.addView(PdaStyle.text(activity, "No movements recorded yet.",
                    13, R.color.pda_secondary_text, false), PdaStyle.row(activity, 4));
            return;
        }
        for (int i = 0; i < rows.length(); i++) {
            JSONObject entry = rows.optJSONObject(i);
            if (entry == null) continue;
            LinearLayout line = row();
            int pad = PdaStyle.dp(activity, 8);
            line.setPaddingRelative(0, pad, 0, pad);
            LinearLayout left = column();
            left.addView(PdaStyle.text(activity, entry.optString("label"), 14, R.color.pda_text, true));
            String when = date(entry.optString("date", ""));
            String who = entry.optString("staff", "");
            String why = entry.optString("reason", "");
            left.addView(PdaStyle.text(activity,
                    when + (who.isEmpty() ? "" : "  ·  " + who) + (why.isEmpty() ? "" : "\n" + why),
                    12, R.color.pda_secondary_text, false));
            line.addView(left, new LinearLayout.LayoutParams(0, -2, 1));
            String change;
            if ("count".equals(entry.optString("type"))) {
                change = "counted " + entry.optString("counted") + "\nbook " + entry.optString("expected");
            } else {
                double qty = entry.optDouble("qty", 0);
                change = (qty > 0 ? "+" : "") + trim(qty) + "\n→ " + trim(entry.optDouble("balance", 0));
            }
            TextView amount = PdaStyle.text(activity, change, 13, R.color.pda_text, true);
            amount.setGravity(android.view.Gravity.END);
            line.addView(amount);
            body.addView(line, PdaStyle.row(activity, 0));
        }
    }

    private void action(LinearLayout body, String label, boolean primary, Runnable run) {
        Button button = new Button(activity);
        button.setText(label);
        PdaStyle.button(button, primary);
        button.setOnClickListener(view -> run.run());
        body.addView(button, PdaStyle.row(activity, 8));
    }

    private void line(LinearLayout body, String label, String value) {
        LinearLayout line = row();
        TextView caption = PdaStyle.text(activity, label, 14, R.color.pda_secondary_text, false);
        line.addView(caption, new LinearLayout.LayoutParams(0, -2, 1));
        TextView shown = PdaStyle.text(activity, value, 14, R.color.pda_text, true);
        shown.setGravity(android.view.Gravity.END);
        line.addView(shown);
        body.addView(line, PdaStyle.row(activity, 10));
    }

    private void tile(LinearLayout holder, String label, String value) {
        LinearLayout cell = column();
        cell.addView(PdaStyle.text(activity, label, 12, R.color.pda_secondary_text, false));
        cell.addView(PdaStyle.text(activity, value, label.isEmpty() ? 12 : 20, R.color.pda_text, true),
                PdaStyle.row(activity, 2));
        holder.addView(cell, new LinearLayout.LayoutParams(0, -2, 1));
    }

    private LinearLayout column() {
        LinearLayout view = new LinearLayout(activity);
        view.setOrientation(LinearLayout.VERTICAL);
        return view;
    }

    private LinearLayout row() {
        LinearLayout view = new LinearLayout(activity);
        view.setOrientation(LinearLayout.HORIZONTAL);
        return view;
    }

    private String money(double value) {
        return String.format(Locale.CANADA, "$%.2f", value);
    }

    private String number(JSONObject fields, String key, String blank) {
        if (fields == null || fields.isNull(key)) return blank;
        String value = fields.optString(key, "");
        return value.isEmpty() ? blank : value;
    }

    /** Blank rather than a guess when either half is missing: a margin computed
     *  against a cost nobody entered is a number that reads as fact. */
    private String margin(JSONObject fields) {
        if (fields == null || fields.isNull("unit_cost")) return "Cost not set";
        double price = fields.optDouble("price", 0);
        double cost = fields.optDouble("unit_cost", 0);
        if (price <= 0) return "No price";
        return String.format(Locale.CANADA, "%.1f%%", (price - cost) / price * 100);
    }

    private String trim(double value) {
        return value == Math.rint(value) ? String.valueOf((long) value) : String.valueOf(value);
    }

    /** The POS sends local time as "YYYY-MM-DDTHH:MM:SS" — shown as it was
     *  stored. Re-parsing it into a Date here would re-introduce the timezone
     *  shift the POS went to trouble to avoid. */
    private String date(String value) {
        if (value == null || value.isEmpty() || "null".equals(value)) return "Never";
        return value.replace('T', ' ').substring(0, Math.min(16, value.length()));
    }
}
