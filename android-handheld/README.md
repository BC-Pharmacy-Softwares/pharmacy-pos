# PharmAid POS PDA

The Android pilot shows the product description, retail price, on-hand
quantity and photo. Staff can enter a physical count and confirm it. It supports the phone
camera and scanners that enter the barcode followed by Enter.

Open **Help & setup** in the app for pairing, product lookup, counts, receiving,
printing, and connection troubleshooting.

## Build the APK

Open this directory in Android Studio with JDK 17 and Android SDK 35. Select
**Build → Build APK(s)**, or run `gradle :app:assembleDebug` with Gradle 8.9.
The pilot APK is at `app/build/outputs/apk/debug/app-debug.apk`. A team member
with repository access can also run the **Handheld Android pilot** workflow
and download the APK artifact. Use a release signing key before wider distribution.

## Install the pilot on Android

In Windows POS, open **Settings → Products & Checkout → Handheld Inventory →
Install the Android app**. Scan the download QR with the phone's camera, then
open the downloaded APK. The same APK is available from the
[latest GitHub release](https://github.com/BC-Pharmacy-Softwares/pharmacy-pos/releases/latest/download/PharmacyPOS-Handheld.apk).
The pilot APK uses a debug signature. If Android rejects an update because the
signature differs, uninstall the previous handheld build, install the new APK,
and pair again.

## Pair with a Windows till

1. Install the current Windows POS on the till.
2. Connect the phone to the staff Wi-Fi. Keep the Windows POS open on the same network.
3. As an Admin, open **Settings → Products & Checkout → Handheld Inventory**.
   Select the Windows address for the staff network and choose **Show pairing QR**.
   If Windows Firewall blocks the connection, allow inbound TCP 38443 on the staff
   network. Keep the port closed to inbound internet traffic.
4. In **PharmAid POS PDA**, choose **Pair with Windows POS** and scan the code from Settings.
5. Scan a front-shop barcode, enter the counted units, and confirm the change.

Use **Refresh connection** after a Wi-Fi interruption. If the session expired, tap
it again to scan a fresh pairing QR. The QR lasts two minutes. A paired session lasts one hour, is held in memory
and uses the pairing administrator's identity in the audit log. Use
**Disconnect handhelds** to revoke all active devices and stop listening. The
inventory connection starts when an administrator opens pairing. A new pair
is needed after the Windows POS or Android app is restarted.

If the phone cannot reach the POS, check that it is on the staff Wi-Fi and
that the selected Windows address belongs to the adapter on that network,
such as Ethernet or Wi-Fi. A guest network can block access to the till
even when both devices have internet access. If the staff network is
reachable, have a Windows administrator verify that the firewall allows
inbound TCP 38443 on the staff network profile for the POS.

Stock must still match the lookup quantity when the POS receives a count. If
stock changed, scan again and verify the count. If the app offers **Retry same
count**, it reuses the same request ID so a lost reply cannot apply the count twice.
Choose **Edit product** after a lookup to change retail details or choose a product
photo from the phone. Tap **Take photo** to open the camera or **Choose from gallery**
to use an existing image. An unused barcode offers **Add product** and creates a custom
retail product. Use a separate shelf count to set on-hand quantity. Photos are stored
with the POS database and included in database exports. Editing requires the updated
Windows POS and remains limited to eligible front-shop products.
Lookup uses the barcode in the till's synced catalogue or custom products.
Import the supplier catalogue into the POS first if it has not been synced.

## The home grid

The home screen is the job list: **Receive stock · Stock count · Adjustment ·
Price check · Print labels · Shelf location · Low stock · Returns · Activity**,
with **Help & setup** below it.

Five of those need a product. Tap the tile, scan the item, and you land on that
job — Stock count and Price check open the product screen, Adjustment and
Returns open the adjustment form, Shelf location opens the product editor. A
scan that finds nothing drops the job rather than holding it for the next
barcode.

**Activity** lists every stock movement across the shop in the last 30 days,
newest first, with who made it.

Purchase orders, expiry checks and recalls are not tiles. The POS keeps no
purchase order, expiry date or lot number, so they would open a page that only
explains itself.

## The product screen

A lookup opens the product screen: price, in stock, reorder point, unit cost,
gross margin, shelf location, when it was last received, units sold in the last
30 days, when it was last counted, and the recent stock movements. It needs the
Windows POS at 2.1.56 or newer; an older till shows what it can and hides the
rest rather than guessing.

**Shelf count** is on that screen. Enter the total physically on the shelf and
tap Save shelf count. The POS records what you counted against what it
expected, then applies the difference, so the variance stays readable
afterwards.

**Adjust stock** records anything that is not a sale or a delivery — damaged,
expired, loss or theft, returned to supplier, found on the shelf, a customer
return, or a manual correction. Enter the number of units as a **positive**
figure; the reason you choose decides whether stock goes up or down. A manual
correction asks for a reason in words. Every adjustment is recorded on the POS
against the paired administrator and appears in the movement list and the audit
log. The same adjustment cannot be applied twice, so a reply lost on the way
back is safe to retry.

Purchase orders, expiry dates and recalls are not offered: the POS keeps no
record behind them yet.

## Ask for more stock

Tap **Add to order**, scan the product and enter how many units are needed.
The line appears at the top of **Reports → Order Suggestions** on the Windows
POS, marked *From handheld* with who asked for it, and stays there until
somebody marks it ordered. The till sends the order to the wholesaler — the
handheld never contacts a wholesaler itself.

## Low stock

Tap **Low stock** for everything at or below its reorder point, with what is on
hand and where it sits. Tap a line to open that product.

## Receive an order

Open **Receive Order**, then **Start scanning**. Each scan adds one unit to the
draft and opens the camera for the next scan. For a box containing several POS
retail units, scan the retail unit barcode and set the total unit quantity
explicitly. Case barcode conversion is unavailable. Go back from the camera to
review the draft, where tapping a line lets you change its quantity or remove it.
Choose **Review & confirm → Confirm & post** to add all quantities to POS stock
together. Unknown and restricted items must be resolved before they can be
included. If confirmation is lost, use **Retry same receipt** on the original
till with the same administrator. The POS applies a receipt only once.
Receiving increases POS retail stock. Use WinRx for receiving into the
dispensing drug inventory.

Individual handheld staff login and offline count entry are future work.

## Send shelf tags to the Windows POS

Open **Shelf Tags / Price Stickers**, scan products, and tap a line to adjust
its number of label copies. Choose **Review labels → Send to POS**. On the
paired till, open **Settings → Printing → Shelf Tags** and use **Add to
products** on the incoming batch. Choose the paper or roll size and print or
save a PDF. Remove the batch from the queue when finished. A label batch
does not change stock.

On Windows, open a product in **Settings → Products & Checkout → Products**
to see the photo saved from the PDA.
