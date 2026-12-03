package ca.pharmacypos.handheld;

import org.json.JSONObject;

import java.io.InputStream;
import java.net.Proxy;
import java.net.URL;
import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import java.security.cert.CertificateException;
import java.security.cert.X509Certificate;

import javax.net.ssl.HttpsURLConnection;
import javax.net.ssl.SSLContext;
import javax.net.ssl.TrustManager;
import javax.net.ssl.X509TrustManager;

final class InventoryConnection {
    private final URL endpoint;
    private final SSLContext tls;
    final String tillId;
    String session;

    InventoryConnection(JSONObject pairing) throws Exception {
        String host = pairing.getString("host");
        int port = pairing.getInt("port");
        String fingerprint = pairing.getString("fingerprint");
        if (!host.matches("[0-9]{1,3}(\\.[0-9]{1,3}){3}") || port != 38443 ||
                !fingerprint.matches("[A-Fa-f0-9]{64}")) {
            throw new IllegalArgumentException("Invalid POS pairing code.");
        }
        endpoint = new URL("https", host, port, "/");
        tillId = fingerprint.toUpperCase(java.util.Locale.ROOT);
        tls = SSLContext.getInstance("TLS");
        tls.init(null, new TrustManager[]{new X509TrustManager() {
            @Override public void checkClientTrusted(X509Certificate[] chain, String authType)
                    throws CertificateException {
                throw new CertificateException("Client certificates are unavailable.");
            }

            @Override public void checkServerTrusted(X509Certificate[] chain, String authType)
                    throws CertificateException {
                if (chain.length == 0) throw new CertificateException("Missing POS certificate.");
                chain[0].checkValidity();
                try {
                    byte[] actual = MessageDigest.getInstance("SHA-256").digest(chain[0].getEncoded());
                    StringBuilder hex = new StringBuilder();
                    for (byte value : actual) hex.append(String.format(java.util.Locale.ROOT, "%02x", value & 0xff));
                    if (!fingerprint.equalsIgnoreCase(hex.toString())) {
                        throw new CertificateException("POS certificate differs from the pairing code.");
                    }
                } catch (java.security.NoSuchAlgorithmException error) {
                    throw new CertificateException(error);
                }
            }

            @Override public X509Certificate[] getAcceptedIssuers() {
                return new X509Certificate[0];
            }
        }}, null);
    }

    JSONObject request(String path, JSONObject data) throws Exception {
        // The pairing address is a local till, so use a direct connection even on Wi-Fi with a proxy.
        HttpsURLConnection connection = (HttpsURLConnection) new URL(endpoint, path).openConnection(Proxy.NO_PROXY);
        connection.setSSLSocketFactory(tls.getSocketFactory());
        // The certificate is authenticated by its exact QR fingerprint.
        connection.setHostnameVerifier((hostname, ignored) -> endpoint.getHost().equals(hostname));
        connection.setInstanceFollowRedirects(false);
        connection.setConnectTimeout(5000);
        connection.setReadTimeout(10000);
        connection.setRequestMethod("POST");
        connection.setRequestProperty("Content-Type", "application/json");
        if (session != null) connection.setRequestProperty("Authorization", "Bearer " + session);
        connection.setDoOutput(true);
        try {
            try (java.io.OutputStream output = connection.getOutputStream()) {
                output.write(data.toString().getBytes(StandardCharsets.UTF_8));
            }
            int status = connection.getResponseCode();
            try (InputStream stream = status == 200 ? connection.getInputStream() : connection.getErrorStream()) {
                if (stream == null) throw new ResponseException(status, "POS returned an empty response.");
                java.io.ByteArrayOutputStream bytes = new java.io.ByteArrayOutputStream();
                byte[] buffer = new byte[2048];
                int count;
                while ((count = stream.read(buffer)) != -1) {
                    int limit = path.startsWith("product") ? 300000 : 16384;
                    if (bytes.size() + count > limit) throw new java.io.IOException("POS response is too large.");
                    bytes.write(buffer, 0, count);
                }
                JSONObject result = new JSONObject(bytes.toString("UTF-8"));
                if (status != 200) throw new ResponseException(status, result.optString("error", "Request failed."));
                return result;
            }
        } finally {
            connection.disconnect();
        }
    }

    static final class ResponseException extends Exception {
        final int status;
        ResponseException(int status, String message) {
            super(message);
            this.status = status;
        }
    }
}
