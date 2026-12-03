package com.geeknative.location

/**
 * Sample call sequence for geeknative-location. It is not a screen.
 * Attach the SDK from `Activity.onCreate` before calling it.
 */
object LocationExamples {
    suspend fun printCurrent(location: GeekNativeLocation) {
        val permission = location.requestForegroundPermissions()
        if (permission.granted) {
            val current = location.getCurrentPosition(LocationOptions(accuracy = LocationAccuracy.HIGH))
            println(current.latitude)
        }
        val subscription = location.watchPosition(
            LocationOptions(accuracy = LocationAccuracy.BALANCED, distanceInterval = 10.0),
        ) { result ->
            when (result) {
                is LocationResult.Success -> println(result.location.latitude)
                is LocationResult.Error -> println(result.error.code)
            }
        }
        subscription.remove()
        location.dispose()
    }
}
