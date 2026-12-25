# Album des Tages

50 Tage, 50 Alben: ab dem 1. Januar 2027 jeden Tag ein Album aus den Top 50 der Rolling-Stone-Liste „500 Greatest Albums of All Time“ (Ausgabe 2023). Die zufällige Reihenfolge ist für alle gleich und wird Tag für Tag um Mitternacht enthüllt.

## Installieren

- **iPhone:** Link in Safari öffnen, auf „Teilen“ tippen, dann „Zum Home-Bildschirm“.
- **Android:** Link in Chrome öffnen, Menü (drei Punkte), dann „Zum Startbildschirm hinzufügen“ bzw. „App installieren“.

Aus WhatsApp heraus öffnet sich der Link manchmal in einem eingebauten Browser. Dann zuerst in Safari bzw. Chrome öffnen.

## Technik

Statische Web-App ohne Server. `data.js` enthält pro Tag einen verschlüsselten Eintrag, der Schlüssel ergibt sich aus dem Datum. Das verhindert versehentliches Spoilern, aber kein absichtliches Spicken.

`data.js` nicht neu erzeugen: `tools/build.ps1` mischt jedes Mal neu und bricht deshalb ab, wenn die Datei schon existiert.

Inoffizielles Fanprojekt, keine Verbindung zu Rolling Stone. Cover werden von Apple-Servern geladen.
