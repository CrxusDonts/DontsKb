plugins {
    id("com.android.application")
    id("org.jetbrains.kotlin.android")
    // The Flutter Gradle Plugin must be applied after the Android and Kotlin Gradle plugins.
    id("dev.flutter.flutter-gradle-plugin")
}

val releaseStore: String? = System.getenv("DONTSKB_ANDROID_KEYSTORE")

val rawVersionName = flutter.versionName
val semverMatch = Regex("^(0|[1-9][0-9]*)\\.(0|[1-9][0-9]*)\\.(0|[1-9][0-9]*)$")
    .matchEntire(rawVersionName)
    ?: throw GradleException("Android versionName must be X.Y.Z, got: $rawVersionName")
val (vMajor, vMinor, vPatch) = semverMatch.destructured.toList().map { it.toLong() }
val computedVersionCode = (vMajor * 1_000_000L + vMinor * 1_000L + vPatch).let {
    if (vMajor > 2100 || vMinor > 999 || vPatch > 999 || it !in 1L..2_100_000_000L) {
        throw GradleException("Android versionCode out of range for $rawVersionName")
    }
    it.toInt()
}

android {
    namespace = "com.ddonts.dontskb.mobile"
    compileSdk = 36
    ndkVersion = flutter.ndkVersion

    compileOptions {
        sourceCompatibility = JavaVersion.VERSION_17
        targetCompatibility = JavaVersion.VERSION_17
    }

    defaultConfig {
        applicationId = "com.ddonts.dontskb.mobile"
        minSdk = 29
        targetSdk = 36
        versionCode = computedVersionCode
        versionName = rawVersionName
        manifestPlaceholders["usesCleartextTraffic"] = "false"
    }

    signingConfigs {
        if (releaseStore != null) {
            create("personalRelease") {
                storeFile = file(releaseStore)
                storePassword = System.getenv("DONTSKB_ANDROID_STORE_PASSWORD")
                keyAlias = System.getenv("DONTSKB_ANDROID_KEY_ALIAS")
                keyPassword = System.getenv("DONTSKB_ANDROID_KEY_PASSWORD")
            }
        }
    }

    buildTypes {
        getByName("debug") {
            applicationIdSuffix = ".debug"
            manifestPlaceholders["usesCleartextTraffic"] = "true"
        }
        getByName("release") {
            if (releaseStore != null) {
                signingConfig = signingConfigs.getByName("personalRelease")
            }
            isMinifyEnabled = true
            isShrinkResources = false
            proguardFiles(
                getDefaultProguardFile("proguard-android-optimize.txt"),
                "proguard-rules.pro",
            )
        }
    }

    packaging {
        jniLibs {
            useLegacyPackaging = false
        }
    }
}

gradle.taskGraph.whenReady {
    if (allTasks.any { it.name.contains("Release") } && releaseStore == null) {
        throw GradleException(
            "Release requires private Android signing configuration (DONTSKB_ANDROID_KEYSTORE)."
        )
    }
}

kotlin {
    compilerOptions {
        jvmTarget = org.jetbrains.kotlin.gradle.dsl.JvmTarget.JVM_17
    }
}

flutter {
    source = "../.."
}

dependencies {
    implementation("androidx.webkit:webkit:1.14.0")
    implementation("androidx.activity:activity-ktx:1.10.1")
    implementation("androidx.core:core-ktx:1.15.0")
    testImplementation("junit:junit:4.13.2")
    testImplementation("org.json:json:20240303")
}
