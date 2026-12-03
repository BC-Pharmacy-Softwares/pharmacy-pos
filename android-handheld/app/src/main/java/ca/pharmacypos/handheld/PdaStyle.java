package ca.pharmacypos.handheld;

import android.content.Context;
import android.content.res.ColorStateList;
import android.graphics.Color;
import android.graphics.Typeface;
import android.graphics.drawable.GradientDrawable;
import android.graphics.drawable.RippleDrawable;
import android.graphics.drawable.StateListDrawable;
import android.view.Gravity;
import android.widget.Button;
import android.widget.EditText;
import android.widget.LinearLayout;
import android.widget.TextView;

final class PdaStyle {
    private PdaStyle() {}

    static int dp(Context context, int size) {
        return Math.round(context.getResources().getDisplayMetrics().density * size);
    }

    static GradientDrawable shape(Context context, int fill, int radius, int border) {
        GradientDrawable shape = new GradientDrawable();
        shape.setColor(context.getColor(fill));
        shape.setCornerRadius(dp(context, radius));
        if (border != 0) shape.setStroke(dp(context, 1), context.getColor(border));
        return shape;
    }

    static LinearLayout.LayoutParams row(Context context, int top) {
        LinearLayout.LayoutParams params = new LinearLayout.LayoutParams(-1, -2);
        params.topMargin = dp(context, top);
        return params;
    }

    static TextView text(Context context, String label, int size, int color, boolean strong) {
        TextView view = new TextView(context);
        view.setText(label);
        view.setTextSize(size);
        view.setTextColor(context.getColor(color));
        if (strong) view.setTypeface(Typeface.create("sans-serif-medium", Typeface.NORMAL));
        return view;
    }

    static void button(Button button, boolean primary) {
        Context context = button.getContext();
        int fill = primary ? R.color.pda_green : R.color.pda_soft_green;
        int label = primary ? Color.WHITE : context.getColor(R.color.pda_green);
        StateListDrawable states = new StateListDrawable();
        states.addState(new int[] {-android.R.attr.state_enabled}, shape(context, R.color.pda_background, 14, R.color.pda_outline));
        states.addState(new int[] {android.R.attr.state_focused}, shape(context, fill, 14, R.color.pda_gold));
        states.addState(new int[0], shape(context, fill, 14, primary ? 0 : R.color.pda_outline));
        button.setBackgroundTintList(null);
        button.setBackground(new RippleDrawable(ColorStateList.valueOf(primary ? 0x33ffffff : 0x251e4031), states, null));
        button.setStateListAnimator(null);
        button.setAllCaps(false);
        button.setTextSize(15);
        button.setGravity(Gravity.CENTER);
        button.setTypeface(Typeface.create("sans-serif-medium", Typeface.NORMAL));
        button.setTextColor(new ColorStateList(new int[][] { {-android.R.attr.state_enabled}, {} },
                new int[] { context.getColor(R.color.pda_disabled_text), label }));
        button.setMinHeight(dp(context, 48));
        button.setPaddingRelative(dp(context, 12), dp(context, 8), dp(context, 12), dp(context, 8));
    }

    static void input(EditText input) {
        Context context = input.getContext();
        StateListDrawable states = new StateListDrawable();
        states.addState(new int[] {-android.R.attr.state_enabled}, shape(context, R.color.pda_background, 12, R.color.pda_outline));
        states.addState(new int[] {android.R.attr.state_focused}, shape(context, R.color.pda_surface, 12, R.color.pda_green));
        states.addState(new int[0], shape(context, R.color.pda_surface, 12, R.color.pda_outline));
        input.setBackgroundTintList(null);
        input.setBackground(states);
        input.setTextColor(context.getColor(R.color.pda_text));
        input.setHintTextColor(context.getColor(R.color.pda_secondary_text));
        input.setTextSize(16);
        input.setMinHeight(dp(context, 48));
        input.setPaddingRelative(dp(context, 12), dp(context, 8), dp(context, 12), dp(context, 8));
    }
}
