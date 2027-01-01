# Album des Tages

50 Tage, 50 Alben: ab dem 1. Januar 2027 jeden Tag ein Album aus den Top 50 der Rolling-Stone-Liste „500 Greatest Albums of All Time“ (Ausgabe 2023). Die zufällige Reihenfolge ist für alle gleich und wird Tag für Tag um Mitternacht enthüllt.

## Installieren

- **iPhone:** Link in Safari öffnen, auf „Teilen“ tippen, dann „Zum Home-Bildschirm“.
- **Android:** Link in Chrome öffnen, Menü (drei Punkte), dann „Zum Startbildschirm hinzufügen“ bzw. „App installieren“.

Aus WhatsApp heraus öffnet sich der Link manchmal in einem eingebauten Browser. Dann zuerst in Safari bzw. Chrome öffnen.

## Gemeinsam bewerten

Sterne, Notizen und Gehört-Häkchen liegen zuerst auf dem Handy und werden über Firebase mit der Gruppe geteilt. Wer ein Album gehört hat, sehen alle in der Gruppe sofort. Sterne und Notizen der anderen gibt die Datenbank erst heraus, wenn man das Album selbst bewertet hat.

Handy und PC als ein Konto nutzen: unter „Gruppe“ auf „Weiteres Gerät verbinden“ tippen und den Link auf dem anderen Gerät öffnen.

1. In der [Firebase-Konsole](https://console.firebase.google.com) ein Projekt im kostenlosen Spark-Tarif anlegen.
2. **Authentication** → Anmeldemethode → **Anonym** aktivieren.
3. **Realtime Database** im gesperrten Modus anlegen (Belgien, europe-west1), unter „Regeln“ den Inhalt von `database.rules.json` veröffentlichen.
4. Eine Web-App hinzufügen, `apiKey` und `databaseURL` in `config.js` eintragen.
5. `sh tools/test-rules.sh` prüft die Regeln gegen das echte Projekt.

Ohne diese Einrichtung bleiben die Einträge nur auf dem eigenen Handy.

## Technik

Statische Web-App ohne Server. `data.js` enthält pro Tag einen verschlüsselten Eintrag, der Schlüssel ergibt sich aus dem Datum. Das verhindert versehentliches Spoilern, aber kein absichtliches Spicken.

`data.js` nicht neu erzeugen: `tools/build.ps1` mischt jedes Mal neu und bricht deshalb ab, wenn die Datei schon existiert.

Inoffizielles Fanprojekt, keine Verbindung zu Rolling Stone. Cover werden von Apple-Servern geladen.
