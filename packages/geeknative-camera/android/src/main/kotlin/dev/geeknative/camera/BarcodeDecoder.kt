package dev.geeknative.camera

import android.graphics.BitmapFactory
import com.google.zxing.BarcodeFormat
import com.google.zxing.BinaryBitmap
import com.google.zxing.DecodeHintType
import com.google.zxing.MultiFormatReader
import com.google.zxing.RGBLuminanceSource
import com.google.zxing.common.GlobalHistogramBinarizer
import com.google.zxing.common.HybridBinarizer

/** Reads one barcode out of a JPEG. An empty [types] list accepts every symbology ZXing knows. */
internal object BarcodeDecoder {
    fun symbology(name: String): BarcodeFormat? = when (name) {
        "qr" -> BarcodeFormat.QR_CODE
        "ean13" -> BarcodeFormat.EAN_13
        "ean8" -> BarcodeFormat.EAN_8
        "code128" -> BarcodeFormat.CODE_128
        "code39" -> BarcodeFormat.CODE_39
        "code93" -> BarcodeFormat.CODE_93
        "upce" -> BarcodeFormat.UPC_E
        "pdf417" -> BarcodeFormat.PDF_417
        "aztec" -> BarcodeFormat.AZTEC
        "data_matrix" -> BarcodeFormat.DATA_MATRIX
        "itf" -> BarcodeFormat.ITF
        "codabar" -> BarcodeFormat.CODABAR
        else -> null
    }

    fun typeName(format: BarcodeFormat): String = when (format) {
        BarcodeFormat.QR_CODE -> "qr"
        BarcodeFormat.EAN_13 -> "ean13"
        BarcodeFormat.EAN_8 -> "ean8"
        BarcodeFormat.CODE_128 -> "code128"
        BarcodeFormat.CODE_39 -> "code39"
        BarcodeFormat.CODE_93 -> "code93"
        BarcodeFormat.UPC_E -> "upce"
        BarcodeFormat.UPC_A -> "upca"
        BarcodeFormat.PDF_417 -> "pdf417"
        BarcodeFormat.AZTEC -> "aztec"
        BarcodeFormat.DATA_MATRIX -> "data_matrix"
        BarcodeFormat.ITF -> "itf"
        BarcodeFormat.CODABAR -> "codabar"
        else -> format.name.lowercase()
    }

    /** Returns the symbology name and the decoded text, or null when the picture has no barcode. */
    fun decode(jpeg: ByteArray, types: List<String>): Pair<String, String>? {
        val bitmap = BitmapFactory.decodeByteArray(jpeg, 0, jpeg.size) ?: return null
        val pixels = IntArray(bitmap.width * bitmap.height)
        bitmap.getPixels(pixels, 0, bitmap.width, 0, 0, bitmap.width, bitmap.height)
        val width = bitmap.width
        val height = bitmap.height
        bitmap.recycle()
        val source = RGBLuminanceSource(width, height, pixels)
        val formats = types.mapNotNull(::symbology)
        val hints = mutableMapOf<DecodeHintType, Any>(
            DecodeHintType.TRY_HARDER to true,
        )
        if (formats.isNotEmpty()) hints[DecodeHintType.POSSIBLE_FORMATS] = formats
        val reader = MultiFormatReader()
        for (binarizer in listOf(HybridBinarizer(source), GlobalHistogramBinarizer(source))) {
            val result = runCatching { reader.decode(BinaryBitmap(binarizer), hints) }.getOrNull()
            if (result != null) return typeName(result.barcodeFormat) to result.text
            reader.reset()
        }
        return null
    }
}
