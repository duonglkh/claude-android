plugins {
    alias(libs.plugins.hidev.android.app)
    alias(libs.plugins.hidev.android.compose)
    alias(libs.plugins.hidev.android.hilt)
    alias(libs.plugins.google.services)
    alias(libs.plugins.firebase.crashlytics)
}

android {
    namespace = "com.example.sampleapp"

    signingConfigs {
        create("release") {
            keyAlias = "CHANGE_ME"
            keyPassword = "CHANGE_ME"
            storeFile = file("../keys/release.jks")
            storePassword = "CHANGE_ME"
        }
    }
    defaultConfig {
        applicationId = "com.example.sample"
        versionCode = getVersionCode()
        versionName = "1.0.6"

        testInstrumentationRunner = "androidx.test.runner.AndroidJUnitRunner"
    }

    flavorDimensions += "environment"

    productFlavors {
        create("production") {
            dimension = "environment"
            manifestPlaceholders["admobAppId"] = "ca-app-pub-0000000000000000~0000000000"
        }

        create("staging") {
            dimension = "environment"
            applicationIdSuffix = ".stg"
            manifestPlaceholders["admobAppId"] = "ca-app-pub-3940256099942544~3347511713"
        }
    }

    buildFeatures {
        buildConfig = true
    }

    buildTypes {
        debug {
            buildConfigField("String", "SOCKET_URL", "\"http://example.invalid:443/sample\"")
        }

        release {
            isMinifyEnabled = true
            isShrinkResources = true
            proguardFiles(
                getDefaultProguardFile("proguard-android-optimize.txt"),
                "proguard-rules.pro"
            )
            signingConfig = signingConfigs.getByName("release")
        }
    }

    bundle {
        language {
            enableSplit = false
        }
    }
}

dependencies {
    implementation(project(":core:common"))
    implementation(project(":feature:canvas"))
    implementation(libs.androidx.core.ktx)
    implementation(platform(libs.androidx.compose.bom))
    testImplementation(libs.junit)
}
