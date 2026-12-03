# PharmAid POS PDA

The Android pilot shows the existing product description, retail price, and on-hand
quantity. Staff can enter a physical count and confirm it. It supports the phone
camera and scanners that enter the barcode followed by Enter.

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

1. Rebuild the Windows installer from the same checkout and update the till.
2. Connect the phone to the staff Wi-Fi. Keep the Windows POS open on the same network.
3. As an Admin, open **Settings → Products & Checkout → Handheld Inventory**.
   Select the Windows address for the staff network and choose **Show pairing QR**.
   If Windows Firewall blocks the connection, allow inbound TCP 38443 on the staff
   network. Keep the port closed to inbound internet traffic.
4. In **PharmAid POS PDA**, choose **Scan POS pairing QR** and scan the code from Settings.
5. Scan a front-shop barcode, enter the counted units, and confirm the change.

The QR lasts two minutes. A paired session lasts one hour, is held in memory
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
The pilot includes front-shop counts and product lookup. Receiving, individual
handheld staff login, and offline count entry are future work.
