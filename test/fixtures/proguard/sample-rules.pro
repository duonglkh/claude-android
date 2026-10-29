# =====================================================================
# R8 rules — release build, minify ON (shrink + obfuscate).
#
# Only keep what R8 cannot infer on its own: reflection / string-name /
# JNI call sites. Every rule below maps to a real call site in this repo.
# =====================================================================

# ---- Crashlytics needs real stack traces ----
# Crash triage for this project relies on stack trace + versionCode. Without
# these two lines, Crashlytics reports are just garbage line numbers.
-keepattributes SourceFile,LineNumberTable
-renamesourcefileattribute SourceFile

# ---- kotlinx.serialization ----
# Models are parsed via a generated serializer: ModelRepository.kt:45 ->
# json.decodeFromString(Model.serializer(), text). The generated $$serializer
# class and Companion.serializer() aren't called directly, so R8 strips them.
# Scoped to core:model — the only module with @Serializable classes.
-keepclassmembers class com.example.app.core.model.** {
    *** Companion;
}
-keep,includedescriptorclasses class com.example.app.core.model.**$$serializer { *; }

# ---- Route: survives process death ----
# navigation/Route.kt — every route implements java.io.Serializable and is
# written into saved-instance-state via rememberSaveable. Java serialization
# reads fields by reflection; R8 stripping an "unused" field restores an
# empty route and bounces the user back to Home. This is the ONLY
# Serializable class in the app (verified: no other usage exists).
-keep class com.example.app.navigation.** { *; }

# ---- Socket.IO ----
# core:network uses io.socket for realtime rooms. The library ships without
# rules and references a few optional classes not present on Android.
-dontwarn io.socket.**
-dontwarn org.conscrypt.**
