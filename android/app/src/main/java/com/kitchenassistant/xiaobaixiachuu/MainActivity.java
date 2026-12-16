package com.kitchenassistant.xiaobaixiachuu;

import com.getcapacitor.BridgeActivity;

public class MainActivity extends BridgeActivity {
    @Override
    protected void onCreate(android.os.Bundle state) {
        registerPlugin(OfflineSpeechPlugin.class);
        super.onCreate(state);
    }
}

