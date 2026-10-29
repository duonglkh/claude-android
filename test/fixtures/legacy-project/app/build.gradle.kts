plugins {
    alias(libs.plugins.android.application)
    alias(libs.plugins.kotlin.android)
}

android {
    namespace = "com.example.legacy"
    compileSdk = 36

    defaultConfig {
        applicationId = "com.example.legacy"
        minSdk = 26
        targetSdk = 36
        versionCode = 42
        versionName = "1.1.26"
    }

    buildTypes {
        release {
            isMinifyEnabled = true
        }
    }
}

dependencies {
    implementation(libs.androidx.core.ktx)
    testImplementation(libs.junit)
}
