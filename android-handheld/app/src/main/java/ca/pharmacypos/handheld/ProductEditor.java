package ca.pharmacypos.handheld;

import android.app.Activity;
import android.app.AlertDialog;
import android.graphics.Bitmap;
import android.graphics.BitmapFactory;
import android.net.Uri;
import android.text.InputType;
import android.util.Base64;
import android.widget.Button;
import android.widget.CheckBox;
import android.widget.EditText;
import android.widget.ImageView;
import android.widget.LinearLayout;
import android.widget.ScrollView;
import android.widget.TextView;

import org.json.JSONException;
import org.json.JSONObject;

import java.io.ByteArrayOutputStream;
import java.io.IOException;
import java.io.InputStream;
import java.util.LinkedHashMap;
import java.util.Map;
import java.util.function.Consumer;

final class ProductEditor {
    private final Activity activity;
    private final String barcode;
    private final JSONObject page;
    private final Runnable takePhoto;
    private final Runnable pickPhoto;
    private final Consumer<JSONObject> save;
    private final Map<String, EditText> text = new LinkedHashMap<>();
    private final Map<String, EditText> number = new LinkedHashMap<>();
    private CheckBox gst, pst;
    private ImageView image;
    private TextView error;
    private String photo;
    private boolean photoChanged;
    private AlertDialog dialog;

    ProductEditor(Activity activity, String barcode, JSONObject page, Runnable takePhoto, Runnable pickPhoto,
                  Consumer<JSONObject> save) {
        this.activity = activity;
        this.barcode = barcode;
        this.page = page;
        this.takePhoto = takePhoto;
        this.pickPhoto = pickPhoto;
        this.save = save;
    }

    void show() {
        boolean creating = page.isNull("id");
        JSONObject values = creating ? new JSONObject() : page.optJSONObject("fields");
        LinearLayout form = new LinearLayout(activity);
        form.setOrientation(LinearLayout.VERTICAL);
        int pad = (int) (20 * activity.getResources().getDisplayMetrics().density);
        form.setPadding(pad, pad / 2, pad, pad);
        field(form, values, text, "description", "Product name");
        field(form, values, number, "price", "Regular retail price");
        field(form, values, number, "unit_cost", "Unit cost");
        gst = tax(form, "GST", values.optBoolean("gst_applicable", creating));
        pst = tax(form, "PST", values.optBoolean("pst_applicable"));
        field(form, values, text, "sku", "SKU");
        text.get("sku").setEnabled(!"catalog".equals(page.optString("source")));
        field(form, values, text, "brand", "Brand");
        field(form, values, text, "category", "Category");
        field(form, values, text, "tags", "Tags");
        field(form, values, text, "location", "Shelf location");
        field(form, values, number, "qty_threshold", "Low-stock threshold");
        field(form, values, number, "sale_price", "Sale price");
        field(form, values, text, "sale_start", "Sale starts (YYYY-MM-DD)");
        field(form, values, text, "sale_end", "Sale ends (YYYY-MM-DD)");
        field(form, values, text, "notes", "Notes");
        image = new ImageView(activity);
        image.setAdjustViewBounds(true);
        image.setMaxHeight(pad * 8);
        image.setContentDescription("Product photo");
        form.addView(image);
        if (!page.isNull("photo")) renderPhoto(page.optString("photo"));
        Button capture = new Button(activity);
        capture.setText("Take photo");
        PdaStyle.button(capture, true);
        capture.setOnClickListener(view -> takePhoto.run());
        form.addView(capture, PdaStyle.row(activity, 8));
        Button choose = new Button(activity);
        choose.setText("Choose from gallery");
        PdaStyle.button(choose, false);
        choose.setOnClickListener(view -> pickPhoto.run());
        form.addView(choose, PdaStyle.row(activity, 8));
        Button remove = new Button(activity);
        remove.setText("Remove photo");
        PdaStyle.button(remove, false);
        remove.setOnClickListener(view -> {
            photo = null;
            photoChanged = true;
            image.setImageDrawable(null);
        });
        form.addView(remove, PdaStyle.row(activity, 8));
        error = new TextView(activity);
        error.setAccessibilityLiveRegion(android.view.View.ACCESSIBILITY_LIVE_REGION_POLITE);
        form.addView(error);
        ScrollView scroll = new ScrollView(activity);
        scroll.addView(form);
        dialog = new AlertDialog.Builder(activity)
                .setTitle((creating ? "Add product" : "Edit product") + " · " + barcode)
                .setView(scroll).setNegativeButton("Cancel", null).setPositiveButton("Save", null).create();
        dialog.show();
        dialog.getButton(AlertDialog.BUTTON_POSITIVE).setOnClickListener(view -> submit(values));
    }

    private void field(LinearLayout form, JSONObject values, Map<String, EditText> fields,
                       String key, String label) {
        EditText field = new EditText(activity);
        field.setSingleLine(true);
        if (fields == number) field.setInputType(InputType.TYPE_CLASS_NUMBER | InputType.TYPE_NUMBER_FLAG_DECIMAL);
        PdaStyle.input(field);
        field.setText(values.isNull(key) ? "" : values.optString(key));
        field.setId(android.view.View.generateViewId());
        TextView caption = new TextView(activity);
        caption.setText(label);
        caption.setLabelFor(field.getId());
        form.addView(caption, PdaStyle.row(activity, 8));
        form.addView(field, PdaStyle.row(activity, 4));
        fields.put(key, field);
    }

    private CheckBox tax(LinearLayout form, String label, boolean value) {
        CheckBox box = new CheckBox(activity);
        box.setText(label);
        box.setChecked(value);
        form.addView(box);
        return box;
    }

    void photoError(String message) {
        if (dialog != null && dialog.isShowing()) error.setText(message);
    }

    void selectPhoto(Uri uri) {
        if (dialog == null || !dialog.isShowing()) return;
        try {
            BitmapFactory.Options options = new BitmapFactory.Options();
            options.inJustDecodeBounds = true;
            try (InputStream input = activity.getContentResolver().openInputStream(uri)) {
                BitmapFactory.decodeStream(input, null, options);
            }
            if (options.outWidth < 1 || options.outHeight < 1) throw new IOException("Invalid image");
            options.inSampleSize = 1;
            while (Math.max(options.outWidth, options.outHeight) / options.inSampleSize > 1200) {
                options.inSampleSize *= 2;
            }
            options.inJustDecodeBounds = false;
            Bitmap bitmap;
            try (InputStream input = activity.getContentResolver().openInputStream(uri)) {
                bitmap = BitmapFactory.decodeStream(input, null, options);
            }
            if (bitmap == null) throw new IOException("Invalid image");
            ByteArrayOutputStream jpeg = new ByteArrayOutputStream();
            for (int quality = 85; quality >= 45; quality -= 10) {
                jpeg.reset();
                if (bitmap.compress(Bitmap.CompressFormat.JPEG, quality, jpeg) && jpeg.size() <= 210000) {
                    photo = Base64.encodeToString(jpeg.toByteArray(), Base64.NO_WRAP);
                    photoChanged = true;
                    image.setImageBitmap(bitmap);
                    error.setText("");
                    return;
                }
            }
            bitmap.recycle();
            error.setText("Choose a smaller photo.");
        } catch (IOException | RuntimeException exception) {
            error.setText("Could not open that photo.");
        }
    }

    private void renderPhoto(String encoded) {
        byte[] jpeg = Base64.decode(encoded, Base64.DEFAULT);
        image.setImageBitmap(BitmapFactory.decodeByteArray(jpeg, 0, jpeg.length));
    }

    private void submit(JSONObject expected) {
        try {
            JSONObject values = new JSONObject();
            for (Map.Entry<String, EditText> field : text.entrySet()) {
                values.put(field.getKey(), field.getValue().getText().toString().trim());
            }
            for (Map.Entry<String, EditText> field : number.entrySet()) {
                String typed = field.getValue().getText().toString().trim();
                values.put(field.getKey(), typed.isEmpty() ? JSONObject.NULL : Double.parseDouble(typed));
            }
            if (values.getString("description").isEmpty() || values.isNull("price")) {
                error.setText("Enter a product name and regular retail price.");
                return;
            }
            values.put("gst_applicable", gst.isChecked()).put("pst_applicable", pst.isChecked());
            JSONObject request = new JSONObject().put("barcode", barcode)
                    .put("id", page.opt("id") == null ? JSONObject.NULL : page.opt("id"))
                    .put("source", page.optString("source")).put("expected", expected)
                    .put("expectedPhoto", page.opt("photo"));
            request.put("fields", values);
            if (photoChanged) request.put("photo", photo == null ? JSONObject.NULL : photo);
            dialog.dismiss();
            save.accept(request);
        } catch (JSONException | NumberFormatException exception) {
            error.setText("Check the product fields and try again.");
        }
    }
}
