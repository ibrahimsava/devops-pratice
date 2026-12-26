package com.example.demo;

import static org.junit.jupiter.api.Assertions.assertEquals;

import org.junit.jupiter.api.Test;

class HelloControllerTests {

    @Test
    void helloRenvoieLeMessageAttendu() {
        assertEquals("Bonjour depuis Spring Boot", new HelloController().hello().get("message"));
    }
}
